// 迁移 runner 的 v15 回归：空库能一路走到 v15，模板表彻底消失。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, schemaVersion, userVersion, countTables } = await import('../../src/core/db/migrator.ts');
const { planMigrationPath } = await import('../../src/core/db/migrations/index.ts');
const { CURRENT_SCHEMA_VERSION } = await import('../../src/core/db/version.ts');

test('空库 → v15：版本写对，templates/template_fields 不存在', () => {
  const db = openRaw(':memory:');
  const applied = migrate(db, { from: 0 });
  assert.deepEqual(applied, Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, i) => i + 1));
  assert.ok(CURRENT_SCHEMA_VERSION >= 15);
  assert.equal(schemaVersion(db), CURRENT_SCHEMA_VERSION);
  assert.equal(userVersion(db), CURRENT_SCHEMA_VERSION);
  assert.equal(countTables(db), 13, '当前版本（含 v17 field_data_long、v20 namespaces、v21 entry_namespaces）共 13 张表');
  const names = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
  for (const t of ['templates', 'template_fields']) assert.equal(names.includes(t), false, `${t} 应已删除`);
  for (const t of ['entries', 'entry_fields', 'folders', 'field_data', 'attachments', 'settings']) {
    assert.ok(names.includes(t), `缺表 ${t}`);
  }
  db.close();
});

test('迁移路径 0→15 连续，重跑空转', () => {
  const steps = planMigrationPath(0);
  assert.ok(steps.length >= 15);
  assert.equal(steps[0].from, 0);
  assert.equal(steps[steps.length - 1].to, CURRENT_SCHEMA_VERSION);
  assert.ok(steps.some((s) => s.to === 15));
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  assert.deepEqual(migrate(db), [], '已到当前版本应空转');
  db.close();
});