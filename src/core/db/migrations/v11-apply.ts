// v10 → v11 的数据搬运：版式/排序从「ext 系统字段」搬进 entries.ext 列。
//
// 三件事：
//   1. 每条条目的 ext 字段值（field_data.value，JSON 文本）→ entries.ext；
//   2. 删掉 ext 字段本身的结构行（entry_fields）——值已搬走，行没有存在意义；
//   3. 删掉只装了 ext 的组（extGroup）：它唯一的成员没了，留着就是一个空面板；
//      其它组如果引用过 ext，把这条引用剪掉（正常数据不会有）。
// 模板字典（template_fields）同样处理：ext 类型退役后，模板里不该再有这个字段。
import type { Conn, Row } from '../driver.ts';

/** 组字段 spec 里的成员表（坏 JSON 当空）。 */
function keysOf(spec: unknown): string[] {
  try {
    const s = JSON.parse(String(spec ?? '{}')) as { keys?: unknown };
    return Array.isArray(s.keys) ? s.keys.map(String) : [];
  } catch {
    return [];
  }
}

function setKeys(spec: unknown, keys: string[]): string {
  let s: Record<string, unknown> = {};
  try {
    s = (JSON.parse(String(spec ?? '{}')) as Record<string, unknown>) || {};
  } catch {
    s = {};
  }
  s.keys = keys;
  return JSON.stringify(s);
}

function dropExtFrom(table: 'entry_fields' | 'template_fields', db: Conn, idCol: string): void {
  // 1) ext 成员本身
  db.run(`DELETE FROM ${table} WHERE key = 'ext' AND type = 'ext'`);
  // 2) 组：只装 ext 的整行删掉；仍引用 ext 的把它从 keys 里剪掉
  const groups = db.all(`SELECT ${idCol} AS id, spec FROM ${table} WHERE type = 'group'`) as Row[];
  for (const g of groups) {
    const keys = keysOf(g.spec);
    if (!keys.includes('ext')) continue;
    const rest = keys.filter((k) => k !== 'ext');
    if (!rest.length) {
      db.run(`DELETE FROM ${table} WHERE ${idCol} = :id`, { id: g.id });
    } else {
      db.run(`UPDATE ${table} SET spec = :spec WHERE ${idCol} = :id`, { spec: setKeys(g.spec, rest), id: g.id });
    }
  }
}

export function applyV11(db: Conn): void {
  // 1. ext 字段值 → entries.ext（空值 / 脏值不搬，读侧另有 sanitize）
  const rows = db.all(
    `SELECT ef.entry_id AS entryId, fd.value AS value
     FROM entry_fields ef JOIN field_data fd ON fd.entry_field_id = ef.id
     WHERE ef.key = 'ext' AND ef.type = 'ext'`,
  ) as Row[];
  for (const r of rows) {
    const val = String(r.value ?? '').trim();
    if (!val || val === 'null') continue;
    try {
      JSON.parse(val);
    } catch {
      continue; // 脏值不搬：宁可回落模板默认编排，也不把坏 JSON 灌进列
    }
    db.run('UPDATE entries SET ext = :v WHERE id = :id', { v: val, id: r.entryId });
  }
  // 2/3. 结构行与模板字典：ext 字段 + 只装它的组
  dropExtFrom('entry_fields', db, 'id');
  dropExtFrom('template_fields', db, 'key');
}
