// v21 回归（任务 #99）：命名空间从「唯一归属」改成「多空间成员」。
//
// 落法：联接表 entry_namespaces(entry_id, namespace_id) 存**自定义空间**的成员行；
// 默认空间是隐式全集（联接表里没有 ns_default 行，「默认空间 = 全部条目」是读侧口径）。
// 老库的 entries.namespace_id 单列归属搬进联接表后 DROP COLUMN——归属只剩一个事实源。
//
// 本文件钉三件事：联接表与外键、单列退役、老库数据搬运；以及**迁移可重跑**
// （版本回退到 20 再跑一次 v21 不炸、成员行不丢）。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, schemaVersion, countTables } = await import('../../src/core/db/migrator.ts');

const AT = '2027-01-02T00:00:00.000Z';

/** 老库形状（v20）：entries 带 namespace_id 单列 + 外键。 */
function seedV20Entry(db, id, title, nsId) {
  db.run(
    `INSERT INTO entries (id, title, tags, created_at, updated_at, description, ext, view_mode, namespace_id)
     VALUES (:id, :title, '[]', :at, :at, '', 'null', 'card', :ns)`,
    { id, title, at: AT, ns: nsId },
  );
}

test('v21：联接表落地（带外键），entries 不再有 namespace_id 单列', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  const names = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r.name));
  assert.ok(names.includes('entry_namespaces'), '联接表应存在');
  assert.equal(countTables(db), 13, 'v21 后共 13 张表');

  const cols = db.all('PRAGMA table_info(entries)').map((r) => String(r.name));
  assert.equal(cols.includes('namespace_id'), false, '归属只有一个事实源：单列应退役');

  const fks = db.all('PRAGMA foreign_key_list(entry_namespaces)').map((f) => `${f.table}.${f.from}`);
  assert.ok(fks.includes('entries.entry_id'), '成员行外键指向 entries');
  assert.ok(fks.includes('namespaces.namespace_id'), '成员行外键指向 namespaces');
  db.close();
});

test('v21：老库的单列归属搬进联接表；默认空间是隐式全集（不落行）', () => {
  const db = openRaw(':memory:');
  migrate(db, { to: 20 });
  db.run("INSERT INTO namespaces (id, name, builtin, sort, created_at, updated_at) VALUES ('ns_a', '资料', 0, 1, NULL, NULL)");
  seedV20Entry(db, 'e_default', '在默认空间', 'ns_default');
  seedV20Entry(db, 'e_a1', '在资料空间', 'ns_a');
  seedV20Entry(db, 'e_a2', '也在资料空间', 'ns_a');

  const applied = migrate(db);
  assert.deepEqual(applied, [21]);
  const rows = db.all('SELECT entry_id, namespace_id FROM entry_namespaces ORDER BY entry_id')
    .map((r) => [String(r.entry_id), String(r.namespace_id)]);
  assert.deepEqual(rows, [['e_a1', 'ns_a'], ['e_a2', 'ns_a']], '只有自定义空间的归属落行');
  db.close();
});

test('v21 可重跑：版本回退到 20 再迁移一次不炸，成员行不丢', () => {
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  db.run("INSERT INTO namespaces (id, name, builtin, sort, created_at, updated_at) VALUES ('ns_a', '资料', 0, 1, NULL, NULL)");
  db.run("INSERT INTO entries (id, title, tags, created_at, updated_at, description, ext, view_mode) VALUES ('e_x', '某条', '[]', :at, :at, '', 'null', 'card')", { at: AT });
  db.run("INSERT INTO entry_namespaces (entry_id, namespace_id) VALUES ('e_x', 'ns_a')");

  // 存量形状重放：把版本退回 20（迁移 runner 会重新跑 v21）。
  db.run("UPDATE meta SET value = '20' WHERE key = 'schema_version'");
  db.exec('PRAGMA user_version = 20');
  assert.equal(schemaVersion(db), 20);

  const applied = migrate(db);
  assert.deepEqual(applied, [21], '版本回退后 v21 应再跑一次');
  const rows = db.all('SELECT entry_id, namespace_id FROM entry_namespaces')
    .map((r) => [String(r.entry_id), String(r.namespace_id)]);
  assert.deepEqual(rows, [['e_x', 'ns_a']], '重跑不炸也不丢成员行');
  const cols = db.all('PRAGMA table_info(entries)').map((r) => String(r.name));
  assert.equal(cols.includes('namespace_id'), false, '重跑后单列仍退役（不会长回来）');
  db.close();
});
