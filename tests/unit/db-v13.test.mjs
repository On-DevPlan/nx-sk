// schema v13（任务 #80）：模板字典的 group 扁平声明折成结构树。
//
// 与 v12（条目）同一套规则：group 行 → container；成员 → parent；sort 按树序收紧；
// 旧合成容器解散；回填幂等。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function freshHome(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  process.env.NX_SK_HOME = dir;
  process.env.NX_SK_STORE = join(dir, 'store.json');
  process.env.NX_SK_STORE_DB = join(dir, 'nxsk.db');
  return dir;
}

const { openRaw } = await import('../../src/core/db/driver.ts');
const { migrate, setMeta } = await import('../../src/core/db/migrator.ts');
const { applyV13 } = await import('../../src/core/db/migrations/v13-apply.ts');

async function makeV12Db() {
  const dir = await freshHome('nx-sk-v13-');
  const dbPath = join(dir, 'nxsk.db');
  const db = openRaw(dbPath);
  migrate(db, { to: 12 });
  setMeta(db, 'store_kind', 'sqlite');
  setMeta(db, 'schema_version', '12');
  setMeta(db, 'created_by', 'nx-sk/test-v12');
  const at = '2026-12-01T00:00:00.000Z';
  const addTpl = (id) => db.run(
    'INSERT INTO templates (id, title, description, "order", source, blank, title_field, title_label, tags, layout, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [id, id, '', 50, null, 0, null, '名称', '[]', 'null', at, at],
  );
  addTpl('t1');
  addTpl('t2');
  const spec = (o) => JSON.stringify(o);
  const rows = [
    // t1：g1 里套 nested；外加旧的资料袋容器 sourceGroup（应解散）
    ['t1', 'g1', '基本', 'group', spec({ key: 'g1', label: '基本', type: 'group', keys: ['a', 'nested'] }), 0],
    ['t1', 'nested', '子组', 'group', spec({ key: 'nested', label: '子组', type: 'group', keys: ['b'] }), 1],
    ['t1', 'a', 'A', 'text', spec({ key: 'a', label: 'A', type: 'text' }), 2],
    ['t1', 'b', 'B', 'text', spec({ key: 'b', label: 'B', type: 'text' }), 3],
    ['t1', 'sourceGroup', '原始资料', 'group', spec({ key: 'sourceGroup', label: '原始资料', type: 'group', keys: ['source'] }), 4],
    ['t1', 'source', '原始资料', 'source', spec({ key: 'source', label: '原始资料', type: 'source' }), 5],
    // t2：没有嵌套，按原 sort
    ['t2', 'g1', '一组', 'group', spec({ key: 'g1', label: '一组', type: 'group', keys: ['x', 'y'] }), 0],
    ['t2', 'x', 'X', 'text', spec({ key: 'x', label: 'X', type: 'text' }), 1],
    ['t2', 'y', 'Y', 'text', spec({ key: 'y', label: 'Y', type: 'text' }), 2],
  ];
  for (const [tid, key, label, type, sp, sort] of rows) {
    db.run(
      'INSERT INTO template_fields (template_id, key, label, type, fill, hint, sensitive, sort, spec) VALUES (?,?,?,?,?,?,?,?,?)',
      [tid, key, label, type, 'normal', '', 0, sort, sp],
    );
  }
  db.close();
  return { dbPath };
}

function readRows(dbPath, templateId) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare('SELECT key, kind, parent, sort, type, spec FROM template_fields WHERE template_id = ? ORDER BY sort, key').all(templateId);
  db.close();
  return rows;
}

test('v13 回填：组折成容器、嵌套与叶子落 parent、sort 变树序、旧容器解散', async () => {
  const { dbPath } = await makeV12Db();
  const { loadStore } = await import('../../src/core/store.ts');
  const store = await loadStore();
  const t1 = store.templates.find((t) => t.id === 't1');
  assert.ok(t1, '模板还在');

  const rows = readRows(dbPath, 't1');
  const byKey = new Map(rows.map((r) => [r.key, r]));
  assert.equal(byKey.size, 5, 'a/b/source 3 个字段 + g1/nested 2 个容器');
  assert.equal(byKey.get('g1').kind, 'container');
  assert.equal(byKey.get('nested').parent, 'g1');
  assert.equal(byKey.get('a').parent, 'g1');
  assert.equal(byKey.get('b').parent, 'nested');
  assert.equal(byKey.has('sourceGroup'), false, '旧资料袋容器应解散');
  assert.equal(byKey.get('source').parent, null);
  const props = JSON.parse(byKey.get('g1').spec);
  assert.equal(props.layout, 'stack');
  assert.equal(props.title, '基本');
  assert.equal('keys' in props, false, '容器不再存 keys');
  // sort 是树序：g1(0) → a(1) → nested(2) → b(3) → source(4)
  assert.deepEqual(rows.map((r) => r.key), ['g1', 'a', 'nested', 'b', 'source']);
});

test('v13 回填：没有嵌套的模板按原 sort；再跑一次幂等', async () => {
  const { dbPath } = await makeV12Db();
  await (await import('../../src/core/store.ts')).loadStore();
  const before = readRows(dbPath, 't2').map((r) => [r.key, r.kind, r.parent, r.sort]);
  const db = openRaw(dbPath);
  applyV13(db);
  db.close();
  const after = readRows(dbPath, 't2').map((r) => [r.key, r.kind, r.parent, r.sort]);
  assert.deepEqual(after, before);
});

test('v13 之后：模板读出来就是树（容器 kind + 字段 parent），不再投影 group/keys', async () => {
  await makeV12Db();
  const templates = await import('../../src/modules/templates/service.ts');
  const got = await templates.getTemplate('t1');
  const containers = got.fieldList.filter((f) => f.kind === 'container' || String(f.type) === 'container').map((f) => f.key);
  assert.deepEqual(containers.sort(), ['g1', 'nested']);
  const g1 = got.fieldList.find((f) => f.key === 'g1');
  assert.equal(g1.parent ?? null, null, 'g1 是顶层容器');
  assert.equal(got.fieldList.find((f) => f.key === 'a').parent, 'g1');
  assert.equal(got.fieldList.find((f) => f.key === 'nested').parent, 'g1', '嵌套容器也挂 parent');
  assert.ok(!('keys' in g1), '不再投影 keys');
  assert.ok(!('group' in got.fieldList.find((f) => f.key === 'a')), '不再投影 group');
  // groupList 是**顶层**容器（嵌套容器在 fieldList 里，parent 指向上层）
  assert.deepEqual(got.groupList.map((g) => g.id), ['g1']);
});
