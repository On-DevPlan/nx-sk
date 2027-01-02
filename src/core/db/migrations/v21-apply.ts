// v20 → v21 的归属关系升级（DDL 见 v21.sql；runner 在同一事务里先执行 DDL 再调这里）。
//
// 口径：命名空间不再是条目的**唯一归属**，而是**成员关系**——同一条条目可以同时
// 属于多个空间。落法是联接表 entry_namespaces(entry_id, namespace_id)：
//   - 存的是**自定义空间**的成员行；默认空间（ns_default）是隐式全集（每个条目天然在），
//     所以联接表里没有 ns_default 行，「默认空间 = 全部条目」是读侧口径而不是写入巧合；
//   - 删空间 → 成员行 CASCADE 掉，条目本身不受影响（还在默认空间可见）；
//   - 删条目 → 成员行 CASCADE 掉，库里不留孤儿成员行。
//
// 幂等性（本步必须可重跑）：runner 在 meta.schema_version >= 21 时会跳过这一步，
// 但版本回退（存量形状重放，参照 tests/web-hub-repair.mjs 的做法）会让它再跑一次。
// 所以这里的每一步都先探现状再动手：
//   - entries 还有 namespace_id 列 → 搬数据 + 删列；
//   - 已经没有这一列（跑过一遍了）→ 什么都不做，联接表里的成员行原样留着。
import { nowIso } from '../../ids.ts';
import type { Conn, Row } from '../driver.ts';

/** 默认空间 id：隐式全集，不在联接表里存行。 */
const DEFAULT_NS = 'ns_default';

export function applyV21(db: Conn): void {
  const at = nowIso();

  const entryCols = (db.all('PRAGMA table_info(entries)') as Row[]).map((r) => String(r.name));
  const hasLegacyColumn = entryCols.includes('namespace_id');

  let moved = 0;
  if (hasLegacyColumn) {
    // 1. 老库的单列归属 → 成员行。
    //    只搬非默认空间：默认空间是隐式全集，老库里 namespace_id='ns_default' 的条目
    //    本来就在默认空间，不需要（也不该）落成显式成员行。
    //    INSERT OR IGNORE 靠联接表主键 (entry_id, namespace_id) 去重——重跑不炸。
    const legacy = db.all(
      `SELECT id, namespace_id FROM entries
       WHERE namespace_id IS NOT NULL AND namespace_id <> '' AND namespace_id <> :def`,
      { def: DEFAULT_NS },
    ) as Row[];
    for (const row of legacy) {
      db.run(
        `INSERT OR IGNORE INTO entry_namespaces (entry_id, namespace_id)
         VALUES (:entryId, :namespaceId)`,
        { entryId: String(row.id), namespaceId: String(row.namespace_id) },
      );
    }
    moved = legacy.length;

    // 2. 删掉旧列与它的索引——归属从此只有一个事实源（联接表），
    //    不留「可独立写入的第二份归属」。
    db.exec('DROP INDEX IF EXISTS ix_entries_namespace');
    db.exec('ALTER TABLE entries DROP COLUMN namespace_id');
  }

  db.run(
    `INSERT INTO meta (key, value, updated_at) VALUES ('migrate_v21', :value, :at)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { value: JSON.stringify({ movedMembers: moved, legacyColumn: hasLegacyColumn }), at },
  );
}
