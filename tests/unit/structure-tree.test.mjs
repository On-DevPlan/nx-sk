// 结构树的纯函数（任务 #76）：move / block-add / block-set / block-remove / block-restore
// 的语义全在这里钉住——服务端与面板共用同一份实现（shared），所以这里绿了，两边都对。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  addBlock, buildTreeFromDefs, dissolveContainers, flattenTree, moveBlock, removeBlock,
  renumber, restoreBlock, rowsToTree, setBlock, treeToDefs, validateTree,
} = await import('../../src/shared/structureTree.ts');

const f = (key, parent = null, sort = 0, extra = {}) => ({
  key, kind: 'field', type: 'text', label: key.toUpperCase(), hint: '', parent, sort, props: {}, ...extra,
});
const c = (key, parent = null, sort = 0, props = {}) => ({
  key, kind: 'container', type: 'group', label: props.title || '', hint: '', parent, sort,
  props: { layout: 'stack', ...props },
});

const layout = (rows) => flattenTree(rows).map(({ row, depth }) => `${'-'.repeat(depth)}${row.key}`);
const parents = (rows) => Object.fromEntries(flattenTree(rows).map(({ row }) => [row.key, row.parent]));

test('move：同父换序（--before 插到谁前面）', () => {
  const tree = [f('a', null, 0), f('b', null, 1), f('c', null, 2)];
  const res = moveBlock(tree, { key: 'c', parent: null, before: 'a' });
  assert.equal(res.changed, true);
  assert.deepEqual(layout(res.rows), ['c', 'a', 'b']);
});

test('move：移入容器（parent = 容器 key），再回到根', () => {
  const tree = [c('g', null, 0), f('a', null, 1), f('b', null, 2)];
  const into = moveBlock(tree, { key: 'b', parent: 'g' });
  assert.deepEqual(layout(into.rows), ['g', '-b', 'a']);
  const back = moveBlock(into.rows, { key: 'b', parent: 'root' });
  assert.deepEqual(layout(back.rows), ['g', 'a', 'b']);
});

test('move：不能把容器拖进自己的子树', () => {
  const tree = [c('g', null, 0), c('inner', 'g', 0)];
  const res = moveBlock(tree, { key: 'g', parent: 'inner' });
  assert.equal(res.changed, false);
  assert.match(res.error, /自己或它的子块/);
});

test('move + side：目标是根上的块 → 就地包一层 row，各占一半', () => {
  const tree = [f('a', null, 0), f('b', null, 1), f('c', null, 2)];
  const res = moveBlock(tree, { key: 'c', parent: null, before: 'b', side: 'right' });
  assert.equal(res.changed, true);
  assert.ok(res.created, '应当新建一个并列容器');
  assert.deepEqual(layout(res.rows), ['a', res.created, '-b', '-c']);
  const row = res.rows.find((r) => r.key === res.created);
  assert.equal(row.props.layout, 'row');
  assert.deepEqual(row.props.ratios, [0.5, 0.5]);
  // 左侧则是新块在前
  const left = moveBlock(tree, { key: 'c', parent: null, before: 'b', side: 'left' });
  assert.deepEqual(layout(left.rows).slice(-2), [`-c`, `-b`]);
});

test('move + side：目标已在 row 里 → 成为旁边一列，比例重新等分', () => {
  const tree = [c('r', null, 0, { layout: 'row', ratios: [0.5, 0.5] }), f('a', 'r', 0), f('b', 'r', 1), f('c', null, 1)];
  const res = moveBlock(tree, { key: 'c', parent: null, before: 'a', side: 'left' });
  assert.deepEqual(layout(res.rows), ['r', '-c', '-a', '-b']);
  const row = res.rows.find((r) => r.key === 'r');
  assert.equal(row.props.ratios.length, 3);
  assert.ok(Math.abs(row.props.ratios.reduce((x, y) => x + y, 0) - 1) < 1e-9, '比例和必须为 1');
});

test('block-add：字段进容器、插在指定兄弟之前；重复 key 报错', () => {
  const tree = [c('g', null, 0), f('a', 'g', 0), f('b', null, 1)];
  const res = addBlock(tree, { key: 'x', type: 'text', label: 'X', parent: 'g', before: 'a' });
  assert.equal(res.changed, true);
  assert.deepEqual(layout(res.rows), ['g', '-x', '-a', 'b']);
  const dup = addBlock(res.rows, { key: 'x' });
  assert.equal(dup.changed, false);
  assert.match(dup.error, /已存在/);
  const box = addBlock(res.rows, { key: 'col1', kind: 'container', layout: 'row', title: '小节' });
  assert.equal(box.changed, true);
  const node = box.rows.find((r) => r.key === 'col1');
  assert.equal(node.props.layout, 'row');
  assert.equal(node.props.title, '小节');
});

test('block-set：title / collapsed / ratios（比例按列数对齐、和为 1）', () => {
  const tree = [c('r', null, 0, { layout: 'row' }), f('a', 'r', 0), f('b', 'r', 1)];
  const titled = setBlock(tree, { key: 'r', title: '两列', collapsed: true });
  const node = titled.rows.find((r) => r.key === 'r');
  assert.equal(node.props.title, '两列');
  assert.equal(node.props.collapsed, true);
  assert.deepEqual(titled.rows.find((r) => r.key === 'r').props.ratios, [0.5, 0.5]);
  const ratio = setBlock(titled.rows, { key: 'r', ratios: [0.3, 0.7] });
  const r2 = ratio.rows.find((r) => r.key === 'r');
  assert.deepEqual(r2.props.ratios.map((x) => Math.round(x * 100)), [30, 70]);
  // 送三档但只有两列 → 按列数等分，不会存出长度不符的数组
  const mismatch = setBlock(ratio.rows, { key: 'r', ratios: [0.2, 0.3, 0.5] });
  assert.equal(mismatch.rows.find((r) => r.key === 'r').props.ratios.length, 2);
});

test('block-set：没有实际变化时 changed=false（不制造无意义的写）', () => {
  const tree = [c('g', null, 0, { title: '基本' })];
  const res = setBlock(tree, { key: 'g', title: '基本' });
  assert.equal(res.changed, false);
});

test('block-remove：容器 → 子块提升一层，顶替它原来的位置', () => {
  const tree = [f('z', null, 0), c('g', null, 1), f('a', 'g', 0), f('b', 'g', 1), f('y', null, 2)];
  const res = removeBlock(tree, 'g');
  assert.equal(res.changed, true);
  assert.deepEqual(layout(res.rows), ['z', 'a', 'b', 'y']);
  assert.deepEqual(res.touched.sort(), ['a', 'b']);
  assert.deepEqual(parents(res.rows), { z: null, a: null, b: null, y: null });
});

test('block-remove / restore：字段是归档，值保留，恢复回原处', () => {
  const tree = [c('g', null, 0), f('a', 'g', 0), f('b', 'g', 1)];
  const removed = removeBlock(tree, 'a');
  assert.deepEqual(layout(removed.rows), ['g', '-b']);
  assert.equal(removed.rows.find((r) => r.key === 'a').archived, true);
  const back = restoreBlock(removed.rows, 'a');
  assert.deepEqual(layout(back.rows), ['g', '-a', '-b']);
  assert.equal(back.rows.find((r) => r.key === 'a').archived, false);
});

test('block-remove / restore：乱序撤回也回原位（靠归档时记下的左右兄弟）', () => {
  const base = [f('a', null, 0), f('b', null, 1), f('c', null, 2), f('d', null, 3)];
  // 删 B、再删 C；先撤 B 再撤 C（非 LIFO）
  const rmB = removeBlock(base, 'b');
  const rmBC = removeBlock(rmB.rows, 'c');
  const backB = restoreBlock(rmBC.rows, 'b');
  assert.deepEqual(layout(backB.rows), ['a', 'b', 'd'], '先撤 B：接回 A 后');
  const backC = restoreBlock(backB.rows, 'c');
  assert.deepEqual(layout(backC.rows), ['a', 'b', 'c', 'd'], '再撤 C：回到 B 与 D 之间（旧实现会变成 A C B D）');
  // 后删先撤（LIFO）也一样对
  const backC2 = restoreBlock(rmBC.rows, 'c');
  const backB2 = restoreBlock(backC2.rows, 'b');
  assert.deepEqual(layout(backB2.rows), ['a', 'b', 'c', 'd'], 'LIFO 顺序也回原位');
  // 归档时记的锚点不能残留到下一次归档
  const meta = backC.rows.find((r) => r.key === 'c').meta || {};
  assert.equal('detachedPrev' in meta, false);
  assert.equal('detachedNext' in meta, false);
});

test('block-remove / restore：容器内连删两块，乱序撤回也按原序回来（P B C）', () => {
  const tree = [c('p', null, 0), f('b', 'p', 0), f('q', null, 1), f('d', 'p', 1)];
  // 先删 B，再删 D（中间隔着归档也不影响锚点）；先撤 B 再撤 D
  const rmB = removeBlock(tree, 'b');
  const rmD = removeBlock(rmB.rows, 'd');
  const backB = restoreBlock(rmD.rows, 'b');
  const backD = restoreBlock(backB.rows, 'd');
  const order = flattenTree(backD.rows).filter(({ row }) => row.parent === 'p').map(({ row }) => row.key);
  assert.deepEqual(order, ['b', 'd'], '容器内两块乱序撤回应为 b d（旧实现会反成 d b）');
  assert.deepEqual(parents(backD.rows), { p: null, b: 'p', d: 'p', q: null });
});

test('自动解散：row 只剩一列 → 拆掉 row；作为列的 stack 只剩一块且没标题 → 拆掉', () => {
  const oneCol = [c('r', null, 0, { layout: 'row' }), f('a', 'r', 0)];
  const out = dissolveContainers(oneCol);
  assert.deepEqual(layout(out.rows), ['a']);
  assert.deepEqual(out.dissolved, ['r']);

  // 一列里套着一列：先拆里层（作为列的 stack），外层 row 变单列后再拆，最后只剩那块
  const column = [c('r', null, 0, { layout: 'row' }), c('s', 'r', 0), f('a', 's', 0)];
  const out2 = dissolveContainers(column);
  assert.deepEqual(layout(out2.rows), ['a']);
  assert.deepEqual(out2.dissolved.sort(), ['r', 's']);
  // 带标题的 stack 不被当成「空壳列」拆掉（标题是用户命名的小节）；但外层的单列 row 仍然该拆
  const titled = [c('r', null, 0, { layout: 'row' }), c('s', 'r', 0, { title: '小节' }), f('a', 's', 0)];
  const out3 = dissolveContainers(titled);
  assert.deepEqual(layout(out3.rows), ['s', '-a']);
  assert.equal(out3.rows.find((r) => r.key === 's').props.title, '小节');
});

test('buildTreeFromDefs：扁平字典（组字段 keys 引用成员）推导出树；treeToDefs 能投影回去', () => {
  const defs = [
    { key: 'g1', label: '基本', type: 'group', keys: ['a', 'b', 'g2'] },
    { key: 'g2', label: '子组', type: 'group', keys: ['c'] },
    { key: 'a', label: 'A', type: 'text' },
    { key: 'b', label: 'B', type: 'text' },
    { key: 'c', label: 'C', type: 'text' },
    { key: 'loose', label: '散', type: 'text' },
  ];
  const tree = buildTreeFromDefs(defs);
  assert.deepEqual(layout(tree), ['g1', '-a', '-b', '-g2', '--c', 'loose']);
  assert.deepEqual(parents(tree), { g1: null, a: 'g1', b: 'g1', g2: 'g1', c: 'g2', loose: null });
  const back = treeToDefs(tree);
  assert.deepEqual(back.find((d) => d.key === 'g1').keys, ['a', 'b', 'g2']);
  assert.deepEqual(back.find((d) => d.key === 'g2').keys, ['c']);
  // 成环的声明被剪断（g1 → g2，g2 又想把 g1 装进去）
  const cyclic = buildTreeFromDefs([
    { key: 'g1', label: 'g1', type: 'group', keys: ['g2'] },
    { key: 'g2', label: 'g2', type: 'group', keys: ['g1'] },
  ]);
  assert.deepEqual(validateTree(cyclic), []);
});

test('rowsToTree：容器行的 props 来自 spec；归档（meta.detached）不算活行', () => {
  const rows = rowsToTree([
    { key: 'g', kind: 'container', type: 'group', label: '基本', hint: '', parent: null, sort: 0, spec: { layout: 'row', title: '基本', ratios: [0.5, 0.5] }, meta: {} },
    { key: 'a', kind: 'field', type: 'text', label: 'A', hint: '', parent: null, sort: 1, spec: {}, meta: { detached: 1 } },
  ]);
  assert.equal(rows[0].props.layout, 'row');
  assert.equal(rows[1].archived, true);
  assert.deepEqual(layout(rows), ['g']);
});

test('validateTree：悬空 parent / 父不是容器 / 成环都能报出来', () => {
  assert.match(validateTree([f('a', 'ghost', 0)])[0], /不存在的行/);
  assert.match(validateTree([f('a', 'b', 0), f('b', null, 0)])[0], /不是容器/);
  const cyclic = [c('x', 'y', 0), c('y', 'x', 0)];
  assert.ok(validateTree(cyclic).some((m) => m.includes('成环')));
  assert.deepEqual(validateTree([c('g', null, 0), f('a', 'g', 0)]), []);
});

test('renumber：兄弟 sort 收紧成密集整数，数组按 DFS 顺序', () => {
  const rows = renumber([f('b', null, 40), f('a', null, 7), c('g', null, 99), f('x', 'g', 5)]);
  // 根顺序按原 sort：a(7) → b(40) → g(99)；数组按 DFS 摊平
  assert.deepEqual(rows.map((r) => [r.key, r.sort]), [['a', 0], ['b', 1], ['g', 2], ['x', 0]]);
});
