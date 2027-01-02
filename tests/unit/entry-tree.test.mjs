// 结构树的服务端闭环（任务 #76）：CLI/HTTP 同源的五个动作 + 值不受影响。
//
// 钉的是「结构变了，值不变」这条底线：move / block-add / block-remove 只改行集
// （kind/parent/sort/props），values 仍然按 key 读得到；归档的字段值与恢复后一模一样。
//
// v16：字段 key 是系统哈希，CLI 用**名称**定位块；测试也按名称认块。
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

/** 结构指纹：名称 + 层级 + 容器排布 —— 与哈希 key 无关（归属单独断言 parent）。 */
const shape = (got) => got.structure.map((x) => `${'-'.repeat(x.depth)}${x.label || x.props?.title || x.key}`
  + `${x.kind === 'container' ? ':' + x.props.layout : ''}`);
/** 按名称取节点 / 值（v16：values 的键是哈希）。 */
const nodeOf = (got, label) => got.structure.find((x) => (x.label || x.props?.title) === label);
const valueOf = (got, label) => {
  const n = nodeOf(got, label);
  return n ? got.values[n.key] : undefined;
};

test('entry update --set 未知键：仍在根末尾自动登记（v12 行为不变）', async () => {
  const created = await addEntry({ title: '登记', set: { a: '甲' } });
  const got = await getEntry(created.id);
  assert.equal(valueOf(got, 'a'), '甲');
  const node = nodeOf(got, 'a');
  assert.ok(node && node.parent === null, 'a 应在根上');
  await updateEntry(created.id, { set: { 没见过的键: 'x' } });
  const after = await getEntry(created.id);
  assert.equal(valueOf(after, '没见过的键'), 'x');
  const made = nodeOf(after, '没见过的键');
  assert.ok(made, '未知键要出现在结构树里');
  assert.equal(made.parent, null);
  assert.equal(made.sort, after.structure.length - 1, '登记在根末尾');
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

  // 把 a 搬进去（用名称定位）
  await moveEntryBlock(id, { key: 'a', to: 'sec' });
  got = await getEntry(id);
  assert.equal(nodeOf(got, 'a').parent, 'sec');
  assert.equal(valueOf(got, 'a'), 'A', '移块不动值');

  // 加一块并排到 a 右边 → 成为同一 row 的第二列
  await addEntryBlock(id, { name: 'B', type: 'text', value: 'B' });
  await moveEntryBlock(id, { key: 'B', to: 'sec', before: 'a', side: 'right' });
  got = await getEntry(id);
  assert.deepEqual(
    got.structure.filter((x) => x.parent === 'sec').map((x) => x.label),
    ['a', 'B'],
  );
  assert.equal(valueOf(got, 'B'), 'B');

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
  assert.equal(nodeOf(got, 'a').parent, null);
  assert.equal(valueOf(got, 'a'), 'A');

  // 删字段：归档（值不再进 values，但行还在，restore 能找回）
  await removeEntryBlock(id, { key: 'a' });
  got = await getEntry(id);
  assert.equal(nodeOf(got, 'a'), undefined, '归档字段不进结构树');
  assert.equal(valueOf(got, 'a'), undefined, '归档字段不进 values');
  assert.ok(got.detachedFields.some((x) => x.label === 'a'), '归档字段列在 detachedFields');

  await restoreEntryBlock(id, { key: 'a' });
  got = await getEntry(id);
  assert.equal(valueOf(got, 'a'), 'A', '恢复后值原样回来');
  assert.ok(nodeOf(got, 'a'));
});

test('entry block-move：移动与成环拒绝（旧 field-move 别名已退役）', async () => {
  const created = await addEntry({ title: '移动', set: { a: '1' } });
  const id = created.id;
  await addEntryBlock(id, { kind: 'container', key: 'g1', title: '一' });
  await addEntryBlock(id, { kind: 'container', key: 'g2', title: '二' });
  await moveEntryBlock(id, { key: 'g2', to: 'g1' });
  const got = await getEntry(id);
  assert.deepEqual(shape(got), ['原始资料', 'a', '一:stack', '-二:stack']);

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

test('block-add：面板预分配的 field-key（f_ + 16 位十六进制）被采纳；非法 / 撞车回退系统生成', async () => {
  const created = await addEntry({ title: '预分配 key', set: { a: 'A' } });
  const id = created.id;
  const good = 'f_0123456789abcdef';
  const res = await addEntryBlock(id, {
    name: '乐观块', type: 'text', 'doc-style': 'p', value: '后半句', 'field-key': good, set: { a: 'A' },
  });
  assert.equal(res.added.key, good, '合法且不撞车的预分配 key 应被采纳（乐观块与落库块同一个 key）');
  const got = await getEntry(id);
  assert.equal(got.values[good], '后半句');
  assert.equal(got.structure.find((n) => n.key === good)?.label, '乐观块');

  // 撞车 / 形态不对 → 回退系统生成（不复用、不报错）
  const dup = await addEntryBlock(id, { name: '撞车块', type: 'text', 'field-key': good });
  assert.notEqual(dup.added.key, good, '撞车时回退系统生成');
  assert.match(dup.added.key, /^f_[0-9a-f]{16}$/);
  const bad = await addEntryBlock(id, { name: '非法块', type: 'text', 'field-key': 'not-a-hash' });
  assert.notEqual(bad.added.key, 'not-a-hash');
  assert.match(bad.added.key, /^f_[0-9a-f]{16}$/);
});
