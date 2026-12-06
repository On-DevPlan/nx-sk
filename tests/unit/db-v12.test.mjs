// schema v12（任务 #76）：把「组字段 keys 引用 + ext 版式/顺序」折成结构树。
//
// 钉的是回填的**四件事**（与 docs/block-tree.md §六 一致）：
//   1. type='group' 行 → kind='container'（props=layout/title/collapsed）；
//   2. 叶子与嵌套组的 parent = 引用它的组 key（没有 = 根）；
//   3. sort 按 ext.order（panels → 各组顺序）摊平，没有 ext 就按 position；
//   4. entries.ext 的 layout/order 清空。
// 再加一致性断言：字段一个不少、parent 指向存在的行、无环、幂等。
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
const { applyV12 } = await import('../../src/core/db/migrations/v12-apply.ts');

/** 造一份**真 v11 库**：两个组（g1 里套一个 nested）、ext 里带顺序。 */
async function makeV11Db() {
  const dir = await freshHome('nx-sk-v12-');
  const dbPath = join(dir, 'nxsk.db');
  const db = openRaw(dbPath);
  migrate(db, { to: 11 });
  setMeta(db, 'store_kind', 'sqlite');
  setMeta(db, 'schema_version', '11');
  setMeta(db, 'created_by', 'nx-sk/test-v11');
  const at = '2026-12-01T00:00:00.000Z';
  db.run(
    'INSERT INTO templates (id, title, description, "order", source, blank, title_field, title_label, tags, layout, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ['t', 'T', '', 50, null, 0, null, '名称', '[]', 'null', at, at],
  );
  const ext = JSON.stringify({
    v: 1,
    order: { fields: ['b', 'a', 'd', 'c'], groups: { g1: ['b', 'a', 'nested'], nested: ['d', 'c'] } },
    layout: { v: 1, mode: 'grid', panels: ['g1'], groups: {} },
  });
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ['e1', 't', '有一棵树', '', ext, '[]', at, at],
  );
  db.run(
    'INSERT INTO entries (id, template_id, title, description, ext, tags, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ['e2', 't', '没有 ext', '', '', '[]', at, at],
  );
  const spec = (o) => JSON.stringify(o);
  const rows = [
    // id, entry, key, label, type, spec, position
    ['f_g1', 'e1', 'g1', '基本', 'group', spec({ key: 'g1', label: '基本', type: 'group', keys: ['a', 'b', 'nested'] }), 0],
    ['f_nested', 'e1', 'nested', '子组', 'group', spec({ key: 'nested', label: '子组', type: 'group', keys: ['c', 'd'] }), 1],
    ['f_a', 'e1', 'a', 'A', 'text', spec({ key: 'a', label: 'A', type: 'text' }), 2],
    ['f_b', 'e1', 'b', 'B', 'text', spec({ key: 'b', label: 'B', type: 'text' }), 3],
    ['f_c', 'e1', 'c', 'C', 'text', spec({ key: 'c', label: 'C', type: 'text' }), 4],
    ['f_d', 'e1', 'd', 'D', 'text', spec({ key: 'd', label: 'D', type: 'text' }), 5],
    // 旧模型合成的两个容器：sourceGroup（资料袋）应当被解散，成员回到根
    ['f_sg', 'e1', 'sourceGroup', '原始资料', 'group', spec({ key: 'sourceGroup', label: '原始资料', type: 'group', keys: ['source'] }), 6],
    ['f_src', 'e1', 'source', '原始资料', 'source', spec({ key: 'source', label: '原始资料', type: 'source' }), 7],
    // e2：没有 ext，按 position 排
    ['g_g1', 'e2', 'g1', '基本', 'group', spec({ key: 'g1', label: '基本', type: 'group', keys: ['a', 'b'] }), 0],
    ['g_a', 'e2', 'a', 'A', 'text', spec({ key: 'a', label: 'A', type: 'text' }), 1],
    ['g_b', 'e2', 'b', 'B', 'text', spec({ key: 'b', label: 'B', type: 'text' }), 2],
  ];
  for (const [id, entryId, key, label, type, sp, position] of rows) {
    db.run(
      'INSERT INTO entry_fields (id, entry_id, template_field_id, key, label, type, hint, spec, fill, position, meta) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [id, entryId, null, key, label, type, '', sp, null, position, '{}'],
    );
  }
  db.close();
  return { dir, dbPath };
}

function readTree(dbPath, entryId) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare('SELECT key, kind, parent, sort, type, label, spec FROM entry_fields WHERE entry_id = ? ORDER BY sort, key').all(entryId);
  const ext = db.prepare('SELECT ext FROM entries WHERE id = ?').get(entryId).ext;
  db.close();
  return { rows, ext };
}

test('v12 回填：组字段折成容器、嵌套组与叶子落到 parent、sort 按 ext.order、旧容器解散', async () => {
  const { dbPath } = await makeV11Db();
  const { loadStore } = await import('../../src/core/store.ts');
  const store = await loadStore();
  assert.ok(store.entries.some((e) => e.id === 'e1'), '迁移后条目还在');

  const { rows, ext } = readTree(dbPath, 'e1');
  const byKey = new Map(rows.map((r) => [r.key, r]));
  assert.equal(byKey.size, 7, '字段一个不少（a/b/c/d/source 5 个 + 两个容器）');
  assert.equal(byKey.get('g1').kind, 'container');
  assert.equal(byKey.get('g1').parent, null);
  assert.equal(byKey.get('nested').kind, 'container');
  assert.equal(byKey.get('nested').parent, 'g1');
  assert.equal(byKey.get('a').parent, 'g1');
  assert.equal(byKey.get('b').parent, 'g1');
  assert.equal(byKey.get('c').parent, 'nested');
  assert.equal(byKey.get('d').parent, 'nested');
  // sourceGroup 被解散：容器行没了，source 回到根
  assert.equal(byKey.has('sourceGroup'), false, '旧资料袋容器应当解散');
  assert.equal(byKey.get('source').parent, null);
  assert.equal(byKey.get('source').kind, 'field');
  // 容器的 props 落在 spec 里：layout/title/collapsed，不再有 keys
  const props = JSON.parse(byKey.get('g1').spec);
  assert.equal(props.layout, 'stack');
  assert.equal(props.title, '基本');
  assert.equal('keys' in props, false, 'keys 不再是真相（归属在孩子的 parent 上）');
  // sort：g1 组内 b(0) → a(1) → nested(2)，nested 里 d → c
  assert.deepEqual(
    rows.filter((r) => r.parent === 'g1').map((r) => r.key),
    ['b', 'a', 'nested'],
  );
  assert.deepEqual(
    rows.filter((r) => r.parent === 'nested').map((r) => r.key),
    ['d', 'c'],
  );
  // 4. entries.ext 的 layout/order 清空（列留着）
  assert.equal(JSON.parse(ext || 'null'), null);
});

test('v12 回填：没有 ext 的条目按 position 排，且迁移幂等', async () => {
  const { dbPath } = await makeV11Db();
  const { loadStore } = await import('../../src/core/store.ts');
  await loadStore();
  const before = readTree(dbPath, 'e2');
  assert.deepEqual(before.rows.filter((r) => r.parent === 'g1').map((r) => r.key), ['a', 'b']);

  // 幂等：对已迁移的库再跑一次回填，行集与顺序一字不变。
  const db = openRaw(dbPath);
  applyV12(db);
  db.close();
  const after = readTree(dbPath, 'e2');
  assert.deepEqual(after.rows.map((r) => [r.key, r.kind, r.parent, r.sort]), before.rows.map((r) => [r.key, r.kind, r.parent, r.sort]));
});

test('v12 之后：entry get 下发结构树，读兼容的 groups/entryFields 仍能用', async () => {
  await makeV11Db();
  const { getEntry } = await import('../../src/modules/entries/crud.ts');
  const got = await getEntry('e1', { template: 't' });
  const structure = got.structure;
  assert.ok(Array.isArray(structure) && structure.length, 'getEntry 应下发结构树');
  const g1 = structure.find((x) => x.key === 'g1');
  assert.equal(g1.kind, 'container');
  assert.equal(g1.depth, 0);
  const nested = structure.find((x) => x.key === 'nested');
  assert.equal(nested.depth, 1);
  const a = structure.find((x) => x.key === 'a');
  assert.equal(a.depth, 1);
  // 读兼容：groups 带 parent、entryFields 带 group（现有面板靠这两个键渲染）
  assert.deepEqual(got.groups.map((g) => g.id).sort(), ['g1', 'nested']);
  assert.equal(got.groups.find((g) => g.id === 'nested').parent, 'g1');
  assert.equal(got.entryFields.find((f) => f.key === 'a').group, 'g1');
  assert.equal(got.entryFields.find((f) => f.key === 'c').group, 'nested');
  // 值仍然按 key 读得到（结构树不碰 values）
  assert.equal(got.values.a, null);
});
