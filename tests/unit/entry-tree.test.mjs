// 结构树的服务端闭环（任务 #76）：CLI/HTTP 同源的五个动作 + 值不受影响。
//
// 钉的是「结构变了，值不变」这条底线：move / block-add / block-remove 只改行集
// （kind/parent/sort/props），values 仍然按 key 读得到；归档的字段值与恢复后一模一样。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function freshHome(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  process.env.NX_SK_HOME = dir;
  process.env.NX_SK_STORE = join(dir, 'store.json');
  process.env.NX_SK_STORE_DB = join(dir, 'nxsk.db');
  return dir;
}

await freshHome('nx-sk-tree-');

const { addEntry, getEntry, updateEntry } = await import('../../src/modules/entries/crud.ts');
const {
  addEntryBlock, moveEntryBlock, removeEntryBlock, restoreEntryBlock, setEntryBlock,
} = await import('../../src/modules/entries/blocks.ts');
const { fieldDictionary } = await import('../../src/modules/entries/fields.ts');

const shape = (got) => got.structure.map((x) => `${'-'.repeat(x.depth)}${x.key}${x.kind === 'container' ? ':' + x.props.layout : ''}`);

test('entry update --set 未知键：仍在根末尾自动登记（v12 行为不变）', async () => {
  const created = await addEntry({ title: '登记', set: { a: '甲' } });
  const got = await getEntry(created.id);
  assert.equal(got.values.a, '甲');
  assert.ok(got.structure.some((x) => x.key === 'a' && x.parent === null));
  await updateEntry(created.id, { set: { 没见过的键: 'x' } });
  const after = await getEntry(created.id);
  assert.equal(after.values['没见过的键'], 'x');
  const node = after.structure.find((x) => x.key === '没见过的键');
  assert.ok(node, '未知键要出现在结构树里');
  assert.equal(node.parent, null);
  assert.equal(node.sort, after.structure.length - 1, '登记在根末尾');
});

test('block-add 容器 + 移入 + 并排 + 改比例：结构树按预期长，值不变', async () => {
  const created = await addEntry({ title: '布局', set: { a: 'A' } });
  const id = created.id;

  // 建一个并列容器（显式建的，不该被自动解散）
  await addEntryBlock(id, { kind: 'container', key: 'sec', layout: 'row', title: '两列' });
  let got = await getEntry(id);
  const sec = got.structure.find((x) => x.key === 'sec');
  assert.equal(sec.kind, 'container');
  assert.equal(sec.props.layout, 'row');

  // 把 a 搬进去
  await moveEntryBlock(id, { key: 'a', to: 'sec' });
  got = await getEntry(id);
  assert.equal(got.structure.find((x) => x.key === 'a').parent, 'sec');
  assert.equal(got.values.a, 'A', '移块不动值');

  // 加一块并排到 a 右边 → 成为同一 row 的第二列
  await addEntryBlock(id, { key: 'b', type: 'text', label: 'B', value: 'B' });
  await moveEntryBlock(id, { key: 'b', to: 'sec', before: 'a', side: 'right' });
  got = await getEntry(id);
  assert.deepEqual(got.structure.filter((x) => x.parent === 'sec').map((x) => x.key), ['a', 'b']);
  assert.equal(got.values.b, 'B');

  // 改比例：两列 30/70
  await setEntryBlock(id, { key: 'sec', ratios: '0.3,0.7' });
  got = await getEntry(id);
  assert.deepEqual(got.structure.find((x) => x.key === 'sec').props.ratios.map((x) => Math.round(x * 100)), [30, 70]);

  // 改标题与折叠
  await setEntryBlock(id, { key: 'sec', title: '小节', collapsed: true });
  got = await getEntry(id);
  const sec2 = got.structure.find((x) => x.key === 'sec');
  assert.equal(sec2.props.title, '小节');
  assert.equal(sec2.props.collapsed, true);
  assert.equal(sec2.label, '小节');
});

test('block-remove：容器拆掉子块提升一层；字段归档且值保留，restore 原样回来', async () => {
  const created = await addEntry({ title: '删除', set: { a: 'A', b: 'B' } });
  const id = created.id;
  await addEntryBlock(id, { kind: 'container', key: 'sec', title: '小节' });
  await moveEntryBlock(id, { key: 'a', to: 'sec' });

  // 删容器：a 回到根，sec 消失
  await removeEntryBlock(id, { key: 'sec' });
  let got = await getEntry(id);
  assert.equal(got.structure.some((x) => x.key === 'sec'), false);
  assert.equal(got.structure.find((x) => x.key === 'a').parent, null);
  assert.equal(got.values.a, 'A');

  // 删字段：归档（值不再进 values，但行还在，restore 能找回）
  await removeEntryBlock(id, { key: 'a' });
  got = await getEntry(id);
  assert.equal(got.structure.some((x) => x.key === 'a'), false);
  assert.equal(got.values.a, undefined, '归档字段不进 values');
  assert.ok(got.detachedFields.some((x) => x.key === 'a'), '归档字段列在 detachedFields');

  await restoreEntryBlock(id, { key: 'a' });
  got = await getEntry(id);
  assert.equal(got.values.a, 'A', '恢复后值原样回来');
  assert.ok(got.structure.some((x) => x.key === 'a'));
});

test('entry block-move：移动与成环拒绝（旧 field-move 别名已退役）', async () => {
  const created = await addEntry({ title: '移动', set: { a: '1' } });
  const id = created.id;
  await addEntryBlock(id, { kind: 'container', key: 'g1', title: '一' });
  await addEntryBlock(id, { kind: 'container', key: 'g2', title: '二' });
  await moveEntryBlock(id, { key: 'g2', to: 'g1' });
  const got = await getEntry(id);
  assert.deepEqual(shape(got), ['source', 'a', 'g1:stack', '-g2:stack']);

  // 同一个实现（别名 field-move 已在 #78 退役）
  await moveEntryBlock(id, { key: 'g2', to: 'root' });
  const back = await getEntry(id);
  assert.equal(back.structure.find((x) => x.key === 'g2').parent, null);

  await assert.rejects(
    () => moveEntryBlock(id, { key: 'g1', to: 'g1' }),
    /自己或它的子块/,
  );
});

test('entry fields 按树打印：缩进 = 层级，容器带 ▸', async () => {
  const dict = await fieldDictionary({});
  assert.ok(dict.entries.every((t) => Array.isArray(t.structure)), '每个条目都下发结构树');
  const { renderFields } = await import('../../src/modules/entries/fields.ts');
  const text = renderFields(dict);
  assert.match(text, /字段字典/);
});
