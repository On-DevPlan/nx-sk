// v14 → v15 的数据迁移：删除「条目模板」概念，并把每个非空白模板转成一个条目。
//
// 为什么全在 apply 里：runner 先执行 v15.sql（只有注释）再调用 apply；转换必须先读
// templates / template_fields，读完才能 DROP。DDL 若放进 .sql，模板表会在转换前消失。
import type { Conn, Row } from '../driver.ts';
import { entryFieldId } from '../identity.ts';
import { SOURCE_FIELD } from '../../fields/source/builtin.ts';

function parseJson(text: unknown, fallback: unknown): unknown {
  if (typeof text !== 'string' || !text) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

function tagsJson(text: unknown): string {
  const v = parseJson(text, []);
  return JSON.stringify(Array.isArray(v) ? v.map(String) : []);
}

function safeEntryId(templateId: string, used: Set<string>): string {
  const base = 'e_tpl_' + templateId.replace(/[^A-Za-z0-9_-]/g, '_');
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}_${n}`;
  used.add(id);
  return id;
}

function tableExists(db: Conn, name: string): boolean {
  return !!db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = :n", { n: name });
}

function columnExists(db: Conn, table: string, name: string): boolean {
  return db.all(`PRAGMA table_info(${table})`).some((r) => String(r.name) === name);
}

/** 给没有任何结构行的旧条目补一个内置「原始资料」行（根，末尾）。 */
function ensureSourceRow(db: Conn, entryId: string): void {
  const have = db.get(
    "SELECT 1 AS x FROM entry_fields WHERE entry_id = :id AND key = :k",
    { id: entryId, k: SOURCE_FIELD.key },
  );
  if (have) return;
  const maxPos = Number(db.scalar(
    'SELECT COALESCE(MAX(position), -1) AS m FROM entry_fields WHERE entry_id = :id', { id: entryId },
  ) ?? -1);
  const maxSort = Number(db.scalar(
    'SELECT COALESCE(MAX(sort), -1) AS m FROM entry_fields WHERE entry_id = :id AND parent IS NULL', { id: entryId },
  ) ?? -1);
  db.run(
    `INSERT INTO entry_fields (id, entry_id, key, label, type, hint, spec, fill, position, meta, kind, parent, sort)
     VALUES (:id, :entryId, :key, :label, :type, :hint, :spec, :fill, :position, '{}', 'field', NULL, :sort)`,
    {
      id: entryFieldId(entryId, SOURCE_FIELD.key), entryId,
      key: SOURCE_FIELD.key, label: SOURCE_FIELD.label, type: SOURCE_FIELD.type,
      hint: SOURCE_FIELD.hint, spec: JSON.stringify({ ...SOURCE_FIELD }),
      fill: SOURCE_FIELD.fill, position: maxPos + 1, sort: maxSort + 1,
    },
  );
}

export function applyV15(db: Conn): void {
  const at = new Date().toISOString();
  const used = new Set((db.all('SELECT id FROM entries') as Row[]).map((r) => String(r.id)));

  const templates = db.all('SELECT * FROM templates ORDER BY rowid') as Row[];
  const expected = templates.filter((t) => !(Number(t.blank) === 1 || String(t.id) === '__blank__'));
  // 标题是 CLI 的定位键：转换出的条目重名会让 `entry get <标题>` 二义。
  // 与已有条目同名时加「（模板）」后缀，再撞就加序号。
  const takenTitles = new Set((db.all('SELECT title FROM entries') as Row[]).map((r) => String(r.title || '')));
  const uniqueTitle = (raw: unknown): string => {
    const base = String(raw || '');
    if (!takenTitles.has(base)) { takenTitles.add(base); return base; }
    let cand = `${base}（模板）`;
    for (let n = 2; takenTitles.has(cand); n += 1) cand = `${base}（模板${n}）`;
    takenTitles.add(cand);
    return cand;
  };

  // v7 给每个旧模板建过一个同名 folder 条目，旧条目都挂在它下面。
  // v15 优先复用这个 folder 条目（把模板结构写进它），不再新建一条同名条目；
  // 否则「求职」会同时有 folder 与 e_tpl_job 两条，标题定位二义。
  const folderByTemplate = new Map<string, string>();
  for (const r of db.all(
    `SELECT e.template_id AS tid, f.parent_id AS fid
       FROM entries e JOIN folders f ON f.entry_id = e.id
      WHERE e.template_id <> '__blank__' AND f.parent_id IS NOT NULL
      ORDER BY f.parent_id, e.id`,
  ) as Row[]) {
    const tid = String(r.tid);
    if (!folderByTemplate.has(tid)) folderByTemplate.set(tid, String(r.fid));
  }
  const blankRootByTitle = new Map<string, string>();
  for (const r of db.all(
    `SELECT e.id AS id, e.title AS title
       FROM entries e JOIN folders f ON f.entry_id = e.id
      WHERE e.template_id = '__blank__' AND f.parent_id IS NULL
      ORDER BY f.sort, e.id`,
  ) as Row[]) {
    const title = String(r.title || '');
    if (!blankRootByTitle.has(title)) blankRootByTitle.set(title, String(r.id));
  }
  const reusedFolderIds = new Set<string>();

  let converted = 0;
  let structureRows = 0;
  const convertedIds: string[] = [];
  for (const t of expected) {
    const templateId = String(t.id);
    // 1) 有旧条目指向这个模板 → 用它们共同的父 folder；
    // 2) 模板没有任何旧条目 → 按标题找 v7 建的同名 root folder；
    // 3) 都没有才新建。
    let entryId = folderByTemplate.get(templateId) || blankRootByTitle.get(String(t.title || '')) || '';
    if (entryId && !reusedFolderIds.has(entryId)) {
      reusedFolderIds.add(entryId);
      db.run(
        `UPDATE entries SET description = CASE WHEN description IS NULL OR description = '' THEN :description ELSE description END,
                            tags = CASE WHEN tags IS NULL OR tags = '[]' THEN :tags ELSE tags END,
                            updated_at = :updatedAt
          WHERE id = :id`,
        {
          id: entryId,
          description: String(t.description ?? ''),
          tags: tagsJson(t.tags),
          updatedAt: t.updated_at == null ? at : String(t.updated_at),
        },
      );
      db.run('UPDATE folders SET sort = :sort WHERE entry_id = :id', { sort: Number(t.order) || 0, id: entryId });
    } else {
      entryId = safeEntryId(templateId, used);
      db.run(
        `INSERT INTO entries (id, title, description, ext, tags, view_mode, created_at, updated_at)
         VALUES (:id, :title, :description, 'null', :tags, 'card', :createdAt, :updatedAt)`,
        {
          id: entryId,
          title: uniqueTitle(t.title),
          description: String(t.description ?? ''),
          tags: tagsJson(t.tags),
          createdAt: t.created_at == null ? at : String(t.created_at),
          updatedAt: t.updated_at == null ? at : String(t.updated_at),
        },
      );
      db.run(
        'INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (:entryId, NULL, :sort, :at)',
        { entryId, sort: Number(t.order) || 0, at },
      );
    }

    const fields = db.all(
      'SELECT * FROM template_fields WHERE template_id = :t ORDER BY sort, rowid',
      { t: templateId },
    ) as Row[];
    fields.forEach((f, index) => {
      const key = String(f.key);
      const kind = String(f.kind) === 'container' || String(f.type) === 'container' || String(f.type) === 'group'
        ? 'container'
        : 'field';
      // sensitive 是模板行上的独立列；v15 之后只认 spec，迁移时必须并进 JSON，
      // 否则历史敏感字段会在新库里丢掉「密文」标记。
      let spec = String(f.spec ?? '{}');
      if (Number(f.sensitive) === 1) {
        try {
          const obj = JSON.parse(spec);
          if (obj && typeof obj === 'object' && obj.sensitive !== true) {
            obj.sensitive = true;
            spec = JSON.stringify(obj);
          }
        } catch { /* 坏 spec 保持原样，读侧会按未知形状兜底 */ }
      }
      db.run(
        `INSERT OR IGNORE INTO entry_fields (id, entry_id, key, label, type, hint, spec, fill, position, meta, kind, parent, sort)
         VALUES (:id, :entryId, :key, :label, :type, :hint, :spec, :fill, :position, '{}', :kind, :parent, :sort)`,
        {
          id: entryFieldId(entryId, key), entryId,
          key, label: String(f.label ?? key),
          type: String(f.type || (kind === 'container' ? 'container' : 'text')),
          hint: String(f.hint ?? ''),
          spec: spec,
          fill: f.fill == null ? null : String(f.fill),
          position: index,
          kind,
          parent: f.parent == null ? null : String(f.parent),
          sort: Number(f.sort) || index,
        },
      );
      structureRows += 1;
    });
    // 模板行里没有 source（罕见：手改过库）→ 补一个内置袋，保证「每个条目都有乱入区」。
    if (!fields.some((f) => String(f.key) === SOURCE_FIELD.key)) ensureSourceRow(db, entryId);
    convertedIds.push(entryId);
    converted += 1;
  }

  // 已有条目一行不动；只给没有任何结构行的旧条目补 source（空白条目从此也不是零行）。
  const orphans = db.all(
    'SELECT id FROM entries WHERE id NOT IN (SELECT DISTINCT entry_id FROM entry_fields)',
  ) as Row[];
  for (const r of orphans) ensureSourceRow(db, String(r.id));

  // 指向模板的内部指针没有意义了；物理删除（不是软删：目标概念已消失）。
  db.run("DELETE FROM attachments WHERE kind = 'section' OR target_kind = 'section'");

  // 模板相关设置键一并退役。
  for (const key of ['defaultTemplate', 'navGroups', 'navHidden', 'navOrder']) {
    db.run('DELETE FROM settings WHERE key = :k', { k: key });
  }

  // 最后才动 DDL。
  db.exec('DROP TABLE IF EXISTS template_fields');
  db.exec('DROP TABLE IF EXISTS templates');
  if (columnExists(db, 'entries', 'template_id')) db.exec('ALTER TABLE entries DROP COLUMN template_id');
  if (columnExists(db, 'entry_fields', 'template_field_id')) db.exec('ALTER TABLE entry_fields DROP COLUMN template_field_id');

  // ── 断言：失败即抛错，整步事务回滚 ──
  if (converted !== expected.length) {
    throw new Error(`v15 转换数量不符：期望 ${expected.length} 个模板，实际 ${converted}`);
  }
  if (tableExists(db, 'templates') || tableExists(db, 'template_fields')) {
    throw new Error('v15 后仍存在 templates / template_fields 表');
  }
  if (columnExists(db, 'entries', 'template_id')) throw new Error('v15 后 entries.template_id 仍在');
  if (columnExists(db, 'entry_fields', 'template_field_id')) throw new Error('v15 后 entry_fields.template_field_id 仍在');
  if (converted > 0) {
    const byEntry = new Map((db.all('SELECT entry_id, COUNT(*) AS n FROM entry_fields GROUP BY entry_id') as Row[])
      .map((r) => [String(r.entry_id), Number(r.n)]));
    const got = convertedIds.reduce((n, id) => n + (byEntry.get(id) || 0), 0);
    if (got < structureRows) {
      throw new Error(`v15 结构行数量不符：期望至少 ${structureRows} 行，实际 ${got}`);
    }
  }

  // 迁移计数（供排障）。
  db.run(
    `INSERT INTO meta (key, value, updated_at) VALUES ('migrate_v15', :v, :at)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { v: JSON.stringify({ templates: expected.length, converted, structureRows, orphanEntries: orphans.length }), at },
  );
}