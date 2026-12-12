// v15 → v16 的数据迁移：字段身份 = 系统哈希 key + 用户名称 + 评论。
//
// 为什么全在 apply 里：runner 先执行 v16.sql（只有注释）再调用 apply；转换必须先读
// entry_fields 每一行的旧 key / label / hint / spec，算出新旧 key 映射，才能 DROP 列。
//
// 五步（见 docs/field-identity-v16.md）：
//   1. 每行 name = label || key（空 label 兜回 key，别丢名字）；
//   2. key 换成 `f_<sha1(entry_id:旧key)[0:16]>`；内置 source 用固定常量 SOURCE_KEY；
//   3. 同一 entry 内 parent 跟着旧 key → 新 key 重映射（容器归属不丢）；
//   4. spec 重写：key 用新值、label 用名称，删掉 label / hint / type 之外的原样保留；
//      hint 非空 → meta.comments = [{ id, text: hint, at }]；
//   5. 值里的引用跟着改：source 袋的 `mapped` 数组、debug 的 `nx-sk://field/<entryId>/<旧key>`
//      定位符；最后 DROP COLUMN label / hint。
//
// 红线：**entry_fields.id 一字不改**。field_data / field_history / entry_attach /
// attachments(kind='field') 全按行 id 挂靠；改 id 等于把这些全部变成孤儿。
// 所以只改 key 列，行 id 保持迁移前的值（不再满足 ef_<sha1(entry_id:key)> 的公式，
// 这不重要——id 只是身份，不是推导规则）。
import type { Conn, Row } from '../driver.ts';
import { hashFieldKey, isFieldHashKey } from '../identity.ts';
import { SOURCE_KEY } from '../../fields/source/builtin.ts';
import { parseLocator, formatLocator } from '../../../shared/locator.ts';

function parseJson(text: unknown, fallback: unknown): unknown {
  if (typeof text !== 'string' || !text) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

function columnExists(db: Conn, table: string, name: string): boolean {
  return db.all(`PRAGMA table_info(${table})`).some((r) => String(r.name) === name);
}

/** 一条旧行在迁移里的身份：旧 key → 新 key，以及要写的名称 / 评论。 */
interface RowPlan {
  id: string;
  oldKey: string;
  newKey: string;
  label: string;
  type: string;
  kind: string;
  oldParent: string | null;
  parent: string | null;
  hint: string;
  spec: Record<string, unknown>;
  meta: Record<string, unknown>;
}

/**
 * 值里内嵌的字段引用重写（v16）：source 袋的 `mapped` 数组、debug 的 locator。
 * 只认「同一个条目内」的旧 key → 新 key（跨条目引用本来就不成立）。
 */
function rewriteRefString(text: string, entryId: string, keyMap: Map<string, string>): string {
  const parts = parseLocator(text);
  if (parts && parts.kind === 'field' && parts.entryId === entryId && parts.key && keyMap.has(parts.key)) {
    return formatLocator({ ...parts, key: keyMap.get(parts.key)! });
  }
  return text;
}

function rewriteValueRefs(value: unknown, entryId: string, keyMap: Map<string, string>): unknown {
  if (typeof value === 'string') return rewriteRefString(value, entryId, keyMap);
  if (Array.isArray(value)) return value.map((x) => rewriteValueRefs(x, entryId, keyMap));
  if (!value || typeof value !== 'object') return value;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'mapped' && Array.isArray(v)) {
      out[k] = v.map((x) => keyMap.get(String(x)) ?? x);
      continue;
    }
    out[k] = rewriteValueRefs(v, entryId, keyMap);
  }
  return out;
}

export function applyV16(db: Conn): void {
  const at = new Date().toISOString();
  // 幂等：hint 列已经没了 = 这库跑过 v16（例如脚本重复执行）。此时 key 已是哈希，
  // 再按「旧 key」算一遍会换掉所有字段的身份，把值留在旧 key 上看起来像丢了。
  const hasHint = columnExists(db, 'entry_fields', 'hint');
  const entries = db.all('SELECT id FROM entries ORDER BY rowid') as Row[];
  let rowsTotal = 0;
  let renamed = 0;
  let comments = 0;
  let valuesRewritten = 0;

  for (const e of entries) {
    const entryId = String(e.id);
    const rows = db.all(
      `SELECT id, key, label, type, ${hasHint ? 'hint' : "'' AS hint"}, spec, meta, kind, parent
         FROM entry_fields WHERE entry_id = :id ORDER BY position, key`,
      { id: entryId },
    ) as Row[];
    if (!rows.length) continue;

    // 1) 先算出每行的新 key（同一条目内保证唯一；哈希撞了就补序号，几乎不可能发生）。
    //    已经是哈希形态的 key 原样保留——重算 = 换一个字段，值就丢了。
    //    **容器行不改 key**：容器不是字段，它的 key 只是结构标识（`g1` / `col1`），
    //    人读的名字是 props.title；哈希它会让 CLI/面板的「移到某组」变成一串乱码。
    const used = new Set<string>();
    const plans: RowPlan[] = rows.map((r) => {
      const oldKey = String(r.key);
      const label = String(r.label ?? '').trim() || oldKey;
      const isContainer = String(r.kind) === 'container';
      const isSource = String(r.type) === 'source' && (oldKey === 'source' || oldKey === SOURCE_KEY);
      let newKey = isContainer || isFieldHashKey(oldKey) ? oldKey : (isSource ? SOURCE_KEY : hashFieldKey(entryId, oldKey));
      for (let n = 2; used.has(newKey); n += 1) newKey = `${newKey.slice(0, 18)}${n}`;
      used.add(newKey);
      const meta = (parseJson(r.meta, {}) as Record<string, unknown>) || {};
      return {
        id: String(r.id),
        oldKey,
        newKey,
        label,
        type: String(r.type ?? ''),
        kind: String(r.kind ?? 'field'),
        oldParent: r.parent == null ? null : String(r.parent),
        parent: null,
        hint: String(r.hint ?? '').trim(),
        spec: (parseJson(r.spec, {}) as Record<string, unknown>) || {},
        meta,
      };
    });

    // 2) 旧 key → 新 key；parent 跟着重映射（指向不存在的行 / 自己 → 归到根）。
    const keyMap = new Map(plans.map((p) => [p.oldKey, p.newKey]));
    const kindOf = new Map(plans.map((p) => [p.newKey, p.kind]));
    for (const p of plans) {
      const mapped = p.oldParent ? keyMap.get(p.oldParent) ?? null : null;
      p.parent = mapped && mapped !== p.newKey && kindOf.get(mapped) === 'container' ? mapped : null;
    }

    // 3) 落库：key / label / parent / spec / meta。
    for (const p of plans) {
      const spec: Record<string, unknown> = { ...p.spec };
      if (p.kind !== 'container') {
        spec.key = p.newKey;
        spec.label = p.label;
      }
      delete spec.hint;
      delete spec.group;
      // 容器的 spec 只保留 props（layout/title/collapsed/ratios）；旧容器 spec 里没有 key/label。
      const meta: Record<string, unknown> = { ...p.meta };
      if (p.hint) {
        const list = Array.isArray(meta.comments) ? meta.comments.slice() : [];
        list.unshift({ id: `c_${p.id}`, text: p.hint, at });
        meta.comments = list;
        comments += 1;
      }
      db.run(
        'UPDATE entry_fields SET key = :key, label = :label, parent = :parent, spec = :spec, meta = :meta WHERE id = :id',
        {
          key: p.newKey, label: p.label, parent: p.parent,
          spec: JSON.stringify(spec), meta: JSON.stringify(meta), id: p.id,
        },
      );
      rowsTotal += 1;
      if (p.oldKey !== p.newKey) renamed += 1;
    }

    // 4) 值里内嵌的引用：source 袋的 mapped 数组、debug 的 locator。
    for (const d of db.all('SELECT id, entry_field_id, value FROM field_data fd WHERE entry_field_id IN (SELECT id FROM entry_fields WHERE entry_id = :id)', { id: entryId }) as Row[]) {
      const raw = String(d.value ?? 'null');
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { continue; }
      const next = rewriteValueRefs(parsed, entryId, keyMap);
      const nextText = JSON.stringify(next);
      if (nextText !== raw) {
        db.run('UPDATE field_data SET value = :value WHERE id = :id', { value: nextText, id: String(d.id) });
        valuesRewritten += 1;
      }
    }
  }

  // 5) DROP 列：label 的语义已经并进「名称」，hint 已退役成评论。
  if (columnExists(db, 'entry_fields', 'hint')) db.exec('ALTER TABLE entry_fields DROP COLUMN hint');
  // label 列**保留**：它就是 v16 的「名称」列（改列名要动 278 处引用，语义已对）。

  // ── 断言：失败即抛错，整步事务回滚 ──
  if (columnExists(db, 'entry_fields', 'hint')) throw new Error('v16 后 entry_fields.hint 仍在');
  // 字段行的 key 必须是哈希；容器行不是字段（key 只是结构标识），不在此列。
  const leftover = db.all(
    "SELECT id, key FROM entry_fields WHERE kind <> 'container' AND type <> 'group' AND key NOT LIKE 'f\\_%' ESCAPE '\\'",
  ) as Row[];
  if (leftover.length) {
    throw new Error(`v16 后仍有非哈希 key：${leftover.slice(0, 5).map((r) => `${r.id}=${r.key}`).join(', ')}`);
  }

  db.run(
    `INSERT INTO meta (key, value, updated_at) VALUES ('migrate_v16', :v, :at)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { v: JSON.stringify({ entries: entries.length, rows: rowsTotal, renamed, comments, valuesRewritten }), at },
  );
}
