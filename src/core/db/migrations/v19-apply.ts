// v18 → v19 的数据搬运（DDL 见 v19.sql；runner 在同一事务里先执行 DDL 再调这里）。
//
// 顺序是硬约束（DROP 的 CASCADE 会带走子表）：
//   1. 先捕获 entry_fields / field_data / entry_attach 三张表全行——DROP TABLE entries
//      会经外键 CASCADE 清空 entry_fields，再经 entry_fields 的 CASCADE 清空
//      field_data 与 entry_attach（driver 每个连接都开 foreign_keys），先捞出来才有得搬；
//   2. entries 重建：entries_new（CHECK 放宽到 card/doc/canvas）→ 搬 → DROP → RENAME；
//   3. 三张子表原样放回：**id / value / 时间戳一字不改**——它们的表与索引都没重建，
//      CASCADE 只清了行，逐行重插即可；
//   4. meta.migrate_v19 计数留档（排障时知道搬了多少）。
//
// 列名全部显式写出：SELECT * 的位置耦合会在将来加列时静默错位。
import { nowIso } from '../../ids.ts';
import type { Conn, Row } from '../driver.ts';

const ENTRY_FIELD_COLS = 'id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort';
const FIELD_DATA_COLS = 'id, entry_field_id, value, created_at, updated_at';
const EDGE_COLS = 'entry_field_id, attachment_id, role, position, note, created_at';

/** 搬运计数写进 meta.migrate_v19（裸 SQL：这里 import migrator 会形成循环依赖）。 */
function writeMeta(conn: Conn, key: string, value: string, at: string): void {
  conn.run(
    `INSERT INTO meta (key, value, updated_at) VALUES (:key, :value, :at)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { key, value, at },
  );
}

export function applyV19(db: Conn): void {
  const at = nowIso();

  // ── 1. 捕获（三张子表全行）──
  const entryRows = db.all('SELECT id, title, tags, description, ext, view_mode, created_at, updated_at FROM entries ORDER BY rowid') as Row[];
  const entryFieldRows = db.all(`SELECT ${ENTRY_FIELD_COLS} FROM entry_fields ORDER BY rowid`) as Row[];
  const fieldDataRows = db.all(`SELECT ${FIELD_DATA_COLS} FROM field_data ORDER BY rowid`) as Row[];
  const edgeRows = db.all(`SELECT ${EDGE_COLS} FROM entry_attach ORDER BY rowid`) as Row[];

  // ── 2. entries 重建（放宽 view_mode CHECK）──
  db.exec(`INSERT INTO entries_new (id, title, tags, description, ext, view_mode, created_at, updated_at)
    SELECT id, title, tags, description, ext, view_mode, created_at, updated_at FROM entries`);
  db.exec('DROP TABLE entries');
  db.exec('ALTER TABLE entries_new RENAME TO entries');

  // ── 3. 子表原样放回（id / value / 时间戳逐列搬运，不做任何加工）──
  for (const r of entryFieldRows) {
    db.run(
      `INSERT INTO entry_fields (${ENTRY_FIELD_COLS})
       VALUES (:id, :entry_id, :key, :label, :type, :spec, :fill, :position, :meta, :kind, :parent, :sort)`,
      r,
    );
  }
  for (const r of fieldDataRows) {
    db.run(
      `INSERT INTO field_data (${FIELD_DATA_COLS})
       VALUES (:id, :entry_field_id, :value, :created_at, :updated_at)`,
      r,
    );
  }
  for (const r of edgeRows) {
    db.run(
      `INSERT INTO entry_attach (${EDGE_COLS})
       VALUES (:entry_field_id, :attachment_id, :role, :position, :note, :created_at)`,
      r,
    );
  }

  writeMeta(db, 'migrate_v19', JSON.stringify({
    entries: entryRows.length,
    entryFields: entryFieldRows.length,
    fieldData: fieldDataRows.length,
    edges: edgeRows.length,
  }), at);
}
