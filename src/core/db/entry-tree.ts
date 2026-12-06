// 条目结构树（schema v12）的落库：把一棵**完整**的行集写回某条目。
//
// 单独一个文件是行数纪律，也是职责边界：repo.ts 管「Store 对象 ↔ 全量重写」，
// 这里管「结构树的增量写」（move / block-add / block-set / block-remove / restore 共用）。
// 两者都只碰 entry_fields，但前者从 Store 物化整表、后者从一棵树算差量。
import { nowIso } from '../ids.ts';
import { getRev, setRev } from './repo.ts';
import { tx } from './tx.ts';
import { entryFieldId, fieldTargetKey } from './identity.ts';
import { BLANK_TEMPLATE_ID } from '../../shared/tree.ts';
import type { Conn, Row } from './driver.ts';
import type { TreeRow } from '../../shared/structureTree.ts';

/**
 * 把一棵**完整**的结构树写回某条目（v12）：只写结构，不碰值。
 *
 * 为什么是全量写：树的操作（move / add / set / remove / restore）都是对行集的变换，
 * 落库时只要「期望的行集」这一份输入，就能同时算出 增/删/改 三类差量——
 * 调用方不必再分动作拼 SQL，也不会出现「移动了但顺序没落」的半截写。
 *
 * 约定：
 *   · 归档 = meta.detached（与 entry-tab 的「移除字段」同一标记），字段行与值都留着；
 *   · 容器行删掉就是删掉（它没有值可丢），子块在调用方已经提升完；
 *   · 字段行**不从树里删**——没出现在行集里的字段行原样保留（防手滑丢值）。
 * @returns 行集是否落盘（false = 条目不存在或行集结构非法）
 */
export function writeEntryTree(db: Conn, entryId: string, tree: TreeRow[]): boolean {
  return tx((conn) => {
    const entry = conn.get('SELECT template_id FROM entries WHERE id = :id', { id: entryId });
    if (!entry) return false;
    const templateId = String(entry.template_id || BLANK_TEMPLATE_ID);
    const existing = conn.all('SELECT id, key, kind, spec, label, meta FROM entry_fields WHERE entry_id = :id ORDER BY position', { id: entryId }) as Row[];
    const byKey = new Map(existing.map((r) => [String(r.key), r]));
    const wanted = new Set(tree.map((r) => r.key));

    // 1. 容器行不在树里 → 删（字段行一律保留：值住在 field_data，删了找不回来）。
    for (const r of existing) {
      if (wanted.has(String(r.key))) continue;
      if (String(r.kind) !== 'container' && String(r.type) !== 'group') continue;
      conn.run('DELETE FROM entry_fields WHERE id = :id', { id: String(r.id) });
    }

    // 2. 逐行 upsert（position = 树里的摊平序，保持旧读路径的顺序语义）。
    tree.forEach((row, index) => {
      const hit = byKey.get(row.key);
      const kind: 'field' | 'container' = row.kind === 'container' ? 'container' : 'field';
      const meta: Record<string, unknown> = { ...(row.meta || {}) };
      if (row.archived === true) meta.detached = 1;
      else delete meta.detached;
      const metaText = JSON.stringify(meta);
      const label = kind === 'container' ? String(row.props.title ?? row.label ?? row.key) : row.label;
      const specText = kind === 'container'
        ? JSON.stringify(row.props || {})
        : (row.spec !== undefined ? JSON.stringify(row.spec) : null);
      const type = kind === 'container' ? 'group' : String(row.type || 'text');
      if (hit) {
        const id = String(hit.id);
        if (specText !== null) {
          conn.run(
            'UPDATE entry_fields SET type = :type, kind = :kind, parent = :parent, sort = :sort, position = :position, label = :label, hint = :hint, spec = :spec, meta = :meta WHERE id = :id',
            { type, kind, parent: row.parent, sort: row.sort, position: index, label, hint: row.hint, spec: specText, meta: metaText, id },
          );
        } else {
          conn.run(
            'UPDATE entry_fields SET type = :type, kind = :kind, parent = :parent, sort = :sort, position = :position, label = :label, hint = :hint, meta = :meta WHERE id = :id',
            { type, kind, parent: row.parent, sort: row.sort, position: index, label, hint: row.hint, meta: metaText, id },
          );
        }
        return;
      }
      // 3. 新行：key 在模板字典里 → 带出身标记，否则是扩展字段。
      const templateFieldId = row.templateFieldId !== undefined && row.templateFieldId !== null
        ? row.templateFieldId
        : (conn.get('SELECT 1 AS x FROM template_fields WHERE template_id = :s AND key = :k', { s: templateId, k: row.key })
          ? fieldTargetKey(templateId, row.key)
          : null);
      const spec = kind === 'container'
        ? JSON.stringify(row.props || {})
        : JSON.stringify(row.spec || { key: row.key, label, type });
      conn.run(
        `INSERT INTO entry_fields (id, entry_id, template_field_id, key, label, type, hint, spec, fill, position, meta, kind, parent, sort)
         VALUES (:id, :entryId, :templateFieldId, :key, :label, :type, :hint, :spec, :fill, :position, :meta, :kind, :parent, :sort)`,
        {
          id: entryFieldId(entryId, row.key), entryId, templateFieldId, key: row.key, label, type,
          hint: row.hint || '', spec, fill: row.fill ?? null, position: index, meta: metaText,
          kind, parent: row.parent, sort: row.sort,
        },
      );
    });

    setRev(conn, getRev(conn) + 1, nowIso());
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

