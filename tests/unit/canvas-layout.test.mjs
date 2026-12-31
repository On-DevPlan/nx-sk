// 任务 #87：画布视图的纯数据层单测。
//
// 钉的是四件事：
//   1. 块 → 节点一一对应：结构树每一行都有节点，key 与块 key 一致；
//   2. 自动排版不重叠（同一层纵向堆叠、跨层横向分列）；
//   3. 链接增删：去重、禁自环、禁悬空端点，删除按 id / from+to 都能命中；
//   4. 脏数据归一：ext 里任何乱七八糟的 canvas 都不崩，退化成空布局。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  parseCanvasLayout, canvasLayoutOf, autoPositions, buildCanvasNodes,
  addCanvasLink, removeCanvasLink, pruneCanvasLinks, clampScale,
  MIN_SCALE, MAX_SCALE,
} = await import('../../src/shared/canvasLayout.ts');

const BLOCKS = [
  { key: 'k1', label: '标题', kind: 'field', type: 'text', depth: 0 },
  { key: 'k2', label: '正文', kind: 'field', type: 'textarea', depth: 0 },
  { key: 'g1', label: '分组', kind: 'container', type: 'group', depth: 0 },
  { key: 'k3', label: '组内块', kind: 'field', type: 'text', depth: 1 },
];

test('画布节点与块一一对应：key 一致、顺序一致、标题同源', () => {
  const nodes = buildCanvasNodes(BLOCKS, { positions: {}, links: [] });
  assert.equal(nodes.length, BLOCKS.length);
  assert.deepEqual(nodes.map((n) => n.key), BLOCKS.map((b) => b.key));
  assert.equal(nodes[0].label, '标题');
  assert.equal(nodes[2].kind, 'container');
  assert.equal(nodes[3].depth, 1);
});

test('自动排版：同层纵向堆叠、跨层横向分列，节点之间不重叠', () => {
  const pos = autoPositions(BLOCKS);
  assert.equal(pos.k1.x, pos.k2.x, '同层同一列');
  assert.ok(pos.k2.y > pos.k1.y, '同层纵向排开');
  assert.ok(pos.k3.x > pos.k1.x, '更深一层往右分列');
  const nodes = buildCanvasNodes(BLOCKS, { positions: {}, links: [] });
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width
        && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.equal(overlap, false, `节点 ${a.key} 与 ${b.key} 不该重叠`);
    }
  }
});

test('已保存的坐标优先于自动排版', () => {
  const nodes = buildCanvasNodes(BLOCKS, { positions: { k1: { x: 999, y: 42 } }, links: [] });
  assert.equal(nodes[0].x, 999);
  assert.equal(nodes[0].y, 42);
});

test('链接：新增去重、禁自环、禁悬空端点；删除按 id 或 from+to 命中', () => {
  const keys = new Set(BLOCKS.map((b) => b.key));
  const base = { positions: {}, links: [] };
  const one = addCanvasLink(base, 'k1', 'k2', keys);
  assert.equal(one.links.length, 1);
  assert.equal(one.links[0].from, 'k1');
  assert.equal(one.links[0].to, 'k2');
  // 重复添加不新增
  assert.equal(addCanvasLink(one, 'k1', 'k2', keys).links.length, 1);
  // 自环不建
  assert.equal(addCanvasLink(one, 'k1', 'k1', keys).links.length, 1);
  // 悬空端点不建
  assert.equal(addCanvasLink(one, 'k1', 'nope', keys).links.length, 1);
  // 按 id 删
  const byId = removeCanvasLink(one, one.links[0].id);
  assert.equal(byId.links.length, 0);
  // 按 from+to 删
  const byPair = removeCanvasLink(one, '', 'k1', 'k2');
  assert.equal(byPair.links.length, 0);
});

test('块被移除后：悬空链接与坐标一并清掉', () => {
  const layout = { positions: { k1: { x: 1, y: 2 }, k9: { x: 3, y: 4 } }, links: [{ id: 'l1', from: 'k1', to: 'k9' }] };
  const pruned = pruneCanvasLinks(layout, new Set(['k1']));
  assert.equal(pruned.links.length, 0);
  assert.deepEqual(Object.keys(pruned.positions), ['k1']);
});

test('脏数据归一：ext.canvas 是任何形状都不崩，退化成空布局', () => {
  assert.deepEqual(parseCanvasLayout(null).links, []);
  assert.deepEqual(parseCanvasLayout('nope').links, []);
  assert.deepEqual(parseCanvasLayout({ links: 'x' }).links, []);
  assert.deepEqual(parseCanvasLayout({ links: [{ from: 'a', to: 'a' }] }).links, [], '自环链接丢掉');
  assert.deepEqual(parseCanvasLayout({ links: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }] }).links.length, 1, '重复链接去重');
  assert.deepEqual(canvasLayoutOf(null).positions, {});
  assert.deepEqual(canvasLayoutOf({ canvas: { positions: { a: { x: 'x', y: 1 } } } }).positions.a, { x: 0, y: 1 });
});

test('缩放夹在合法区间内', () => {
  assert.equal(clampScale(0.01), MIN_SCALE);
  assert.equal(clampScale(99), MAX_SCALE);
  assert.equal(clampScale('x'), 1);
  assert.equal(clampScale(1.5), 1.5);
});
