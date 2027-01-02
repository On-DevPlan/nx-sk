// v19 → v20 的数据搬运与约束落地（DDL 见 v20.sql；runner 在同一事务里先执行 DDL 再调这里）。
//
// SQLite 不允许 `ALTER TABLE ... ADD COLUMN ... REFERENCES ... NOT NULL DEFAULT ...`，
// 所以沿用 v19 的重建表姿势：捕获子表全行 → 建带外键的 entries_new → 搬 → DROP → RENAME
// → 子表原样放回（id / value / 时间戳一字不改），最后补索引与 meta 留档。
import { nowIso } from '../../ids.ts';
import type { Conn, Row } from '../driver.ts';

const ENTRY_COLS = 'id, title, tags, description, ext, view_mode, created_at, updated_at, namespace_id';
const ENTRY_FIELD_COLS = 'id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort';
const FIELD_DATA_COLS = 'id, entry_field_id, value, created_at, updated_at';
const EDGE_COLS = 'entry_field_id, attachment_id, role, position, note, created_at';

export function applyV20(db: Conn): void {
  const at = nowIso();

  // 0. 加列与回填（重跑安全：ALTER 没有 IF NOT EXISTS，先探列再动；回填只碰 NULL/空串，
  //    对已经是 v20 形状的库是 no-op）。放这里而不是 v20.sql，原因见 v20.sql 尾注。
  const entryCols = (db.all('PRAGMA table_info(entries)') as Row[]).map((r) => String(r.name));
  if (!entryCols.includes('namespace_id')) {
    db.exec('ALTER TABLE entries ADD COLUMN namespace_id TEXT');
  }
  db.exec(`UPDATE entries SET namespace_id = 'ns_default' WHERE namespace_id IS NULL OR namespace_id = ''`);

  // 1. 捕获要跨 DROP CASCADE 存活的全行
  const entryRows = db.all(`SELECT ${ENTRY_COLS} FROM entries ORDER BY rowid`) as Row[];
  const entryFieldRows = db.all(`SELECT ${ENTRY_FIELD_COLS} FROM entry_fields ORDER BY rowid`) as Row[];
  const fieldDataRows = db.all(`SELECT ${FIELD_DATA_COLS} FROM field_data ORDER BY rowid`) as Row[];
  const edgeRows = db.all(`SELECT ${EDGE_COLS} FROM entry_attach ORDER BY rowid`) as Row[];

  // 2. 重建 entries（namespace_id 带外键，NOT NULL DEFAULT 'ns_default'）
  db.exec(`CREATE TABLE entries_new (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
    created_at   TEXT,
    updated_at   TEXT,
    description  TEXT NOT NULL DEFAULT '',
    ext          TEXT NOT NULL DEFAULT '',
    view_mode    TEXT NOT NULL DEFAULT 'card' CHECK (view_mode IN ('card', 'doc', 'canvas')),
    namespace_id TEXT NOT NULL DEFAULT 'ns_default'
      REFERENCES namespaces(id) ON UPDATE CASCADE ON DELETE RESTRICT
  )`);
  db.exec(`INSERT INTO entries_new (${ENTRY_COLS})
    SELECT ${ENTRY_COLS} FROM entries`);
  db.exec('DROP TABLE entries');
  db.exec('ALTER TABLE entries_new RENAME TO entries');
  db.exec('CREATE INDEX IF NOT EXISTS ix_entries_namespace ON entries (namespace_id)');

  // 3. 子表原样放回
  for (const r of entryFieldRows) {
    db.run(
      `INSERT INTO entry_fields (${ENTRY_FIELD_COLS})
       VALUES (:id, :entry_id, :key, :label, :type, :spec, :fill, :position, :meta, :kind, :parent, :sort)`,
      r,
    );
  }
  for (const r of fieldDataRows) {
    db.run(
      `INSERT INTO field_data (${FIELD_DATA_COLS}) VALUES (:id, :entry_field_id, :value, :created_at, :updated_at)`,
      r,
    );
  }
  for (const r of edgeRows) {
    db.run(
      `INSERT INTO entry_attach (${EDGE_COLS}) VALUES (:entry_field_id, :attachment_id, :role, :position, :note, :created_at)`,
      r,
    );
  }

  db.run(
    `INSERT INTO meta (key, value, updated_at) VALUES ('migrate_v20', :value, :at)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    { value: JSON.stringify({ entries: entryRows.length, namespaces: 1 }), at },
  );
}
