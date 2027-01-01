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
  wheelZoomSteps, wheelZoomFactor, WHEEL_ZOOM_PER_100,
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

// 任务 #91：滚轮 delta 归一——微小触控板 delta 不再被当成一整格 10% 缩放，
// 方向与旧实现一致（向上滚 = 放大），deltaMode=1/2 折算成像素。
test('滚轮归一：标准格 deltaY=±100 → 正负一格，微小 delta 按比例折算', () => {
  assert.equal(wheelZoomSteps(-100), 1, '向上滚一格 = +1（放大）');
  assert.equal(wheelZoomSteps(100), -1, '向下滚一格 = -1（缩小）');
  assert.equal(wheelZoomSteps(-120), 1.2);
  assert.equal(wheelZoomSteps(0), 0);
  assert.equal(wheelZoomSteps(Number.NaN), 0);
  // 触控板小 delta：不再被放大成一整格
  assert.ok(Math.abs(wheelZoomSteps(-3) - 0.03) < 1e-9, 'deltaY=-3 → 0.03 格');
  assert.ok(Math.abs(wheelZoomSteps(8) + 0.08) < 1e-9, 'deltaY=+8 → -0.08 格');
  // deltaMode：1=行（×16px 折算），2=页（×视口高度折算）
  assert.ok(Math.abs(wheelZoomSteps(-2, 1) - 0.32) < 1e-9, 'deltaMode=1：-2 行 → -32px → 0.32 格');
  assert.ok(Math.abs(wheelZoomSteps(1, 2, 100) + 1) < 1e-9, 'deltaMode=2：1 页（100px 视口）→ 1 格（缩小）');
  assert.ok(Math.abs(wheelZoomSteps(-1, 2, 100) - 1) < 1e-9);
  // 单格上限 ±3：浏览器惯性合并的大 delta 不会一次甩飞画面
  assert.equal(wheelZoomSteps(-800), 3);
  assert.equal(wheelZoomSteps(900), -3);
  // Playwright 合成事件可能带 undefined 的 deltaMode，按像素处理
  assert.equal(wheelZoomSteps(-100, undefined), 1);
});

test('滚轮缩放系数：连续函数，一格 = 10%，微小 delta 只缩放对应比例', () => {
  assert.ok(Math.abs(wheelZoomFactor(1) - WHEEL_ZOOM_PER_100) < 1e-9, '1 格 = 1.1');
  assert.ok(Math.abs(wheelZoomFactor(-1) - 1 / WHEEL_ZOOM_PER_100) < 1e-9, '-1 格 = 1/1.1');
  assert.ok(Math.abs(wheelZoomFactor(0) - 1) < 1e-9, '0 格不动');
  // 连续性：0.1 格 ≈ 0.96%，而不是旧实现的整格 10%
  assert.ok(wheelZoomFactor(0.1) > 1 && wheelZoomFactor(0.1) < 1.01,
    `0.1 格应约 1.0096，实际 ${wheelZoomFactor(0.1).toFixed(4)}`);
  // 幂等性：10 个 0.1 格 == 1 格（误差内）
  let s = 1;
  for (let i = 0; i < 10; i += 1) s *= wheelZoomFactor(0.1);
  assert.ok(Math.abs(s - WHEEL_ZOOM_PER_100) < 1e-9);
});

