// 迁移 runner 的 v16 回归：空库能一路走到 v16，字段身份收敛成哈希 key + 名称 + 评论。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, schemaVersion, userVersion, countTables } = await import('../../src/core/db/migrator.ts');
const { planMigrationPath } = await import('../../src/core/db/migrations/index.ts');
const { CURRENT_SCHEMA_VERSION } = await import('../../src/core/db/version.ts');

test('空库 → v16：版本写对，表数不变，hint 列消失', () => {
  const db = openRaw(':memory:');
  const applied = migrate(db, { from: 0 });
  assert.deepEqual(applied, Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, i) => i + 1));
  assert.equal(CURRENT_SCHEMA_VERSION, 21);
  assert.equal(schemaVersion(db), 21);
  assert.equal(userVersion(db), 21);
  assert.equal(countTables(db), 13, 'v21 后应是 13 张表（v20 的 12 张 + entry_namespaces 联接表）');
  const cols = db.all('PRAGMA table_info(entry_fields)').map((r) => r.name);
  assert.equal(cols.includes('hint'), false, 'v16 后 hint 列应删除');
  assert.ok(cols.includes('label'), 'label 列保留（它就是「名称」）');
  db.close();
});

test('迁移路径 0→21 连续，重跑空转', () => {
  const steps = planMigrationPath(0);
  assert.equal(steps.length, 21);
  assert.equal(steps[0].from, 0);
  assert.equal(steps[steps.length - 1].to, 21);
  const db = openRaw(':memory:');
  migrate(db, { from: 0 });
  assert.deepEqual(migrate(db), [], '已到当前版本应空转');
  db.close();
});
