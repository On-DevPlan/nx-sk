// 任务 #90：画布手势的几何与选中规则单测。
//
// 钉的是四件事（口径一律以 NX-PG 为准）：
//   1. 切线命中：线段穿过节点矩形 / 穿过连线（CollisionBox.isIntersectsWithLine 的矩形版）；
//   2. 框选语义：**方向决定**——向右拖 = intersect（碰到就算），向左拖 = contain（完全装下才算）
//      （NX-PG 的 Settings.rectangleSelectWhenRight/WhenLeft 默认值）；
//   3. 修饰键口径：普通点击 = 只留它；Ctrl = 加选；Ctrl+Shift = 反选；Shift = 加选
//      （ControllerEntityClickSelectAndMove）；Ctrl 框选 = 交叉选择；Shift 框选 = 只加不清
//      （rectangleSelectEngine）；
//   4. 框选的优先级：选中了节点就不再选连线（NX-PG 的 Entity > Edge）。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  AXIS_LOCK_THRESHOLD, CLICK_THRESHOLD_PX, rectBetween, rectContainsRect, rectsOverlap,
  rectSelectsRect, rectSelectsSegment, segmentHitsRect, segmentsIntersect, selectModeFor,
} = await import('../../src/shared/canvasGestures.ts');
const {
  applyClickSelection, mergeSelection, pickByRect, rectSelectionOf,
} = await import('../../src/web/frontend/pages/entries/canvasSelection.ts');

const NODE = { x: 100, y: 100, width: 200, height: 52 };
const BOX = rectBetween({ x: 0, y: 0 }, { x: 400, y: 300 });

test('切线：线段穿过节点矩形就算命中（NX-PG 的 isIntersectsWithLine）', () => {
  // 从左到右横穿节点。
  assert.equal(segmentHitsRect(0, 126, 400, 126, NODE), true);
  // 擦着上边过去。
  assert.equal(segmentHitsRect(0, 100, 400, 100, NODE), true);
  // 从上方掠过，碰不到。
  assert.equal(segmentHitsRect(0, 40, 400, 40, NODE), false);
  // 端点落在节点里。
  assert.equal(segmentHitsRect(150, 120, 0, 0, NODE), true);
});

test('切线：两条线段相交（连线被切线穿过）', () => {
  assert.equal(segmentsIntersect(0, 0, 100, 100, 0, 100, 100, 0), true);
  assert.equal(segmentsIntersect(0, 0, 10, 10, 20, 20, 30, 30), false);
  // 端点相接也算。
  assert.equal(segmentsIntersect(0, 0, 10, 0, 10, 0, 10, 10), true);
});

test('框选方向决定语义：向右拖 = intersect，向左拖 = contain（NX-PG 的 Settings 默认值）', () => {
  assert.equal(selectModeFor(0, 100), 'intersect');
  assert.equal(selectModeFor(100, 0), 'contain');
  // 垂直拖（起止同 x）算向左那档。
  assert.equal(selectModeFor(50, 50), 'contain');
});

test('框选：contain 要完全装下，intersect 只要有重叠（NX-PG 的 isContainedByRectangle / isIntersectsWithRectangle）', () => {
  const inner = { x: 150, y: 120, width: 20, height: 20 };
  // 只压到一半（右边缘超出框外）：contain 不算，intersect 算。
  const partial = { x: 350, y: 120, width: 100, height: 20 };
  assert.equal(rectSelectsRect(inner, BOX, 'contain'), true);
  assert.equal(rectSelectsRect(inner, BOX, 'intersect'), true);
  // 只压到一半：contain 不算，intersect 算。
  assert.equal(rectSelectsRect(partial, BOX, 'contain'), false);
  assert.equal(rectSelectsRect(partial, BOX, 'intersect'), true);
  assert.equal(rectContainsRect(BOX, inner), true);
  assert.equal(rectContainsRect(BOX, partial), false);
  assert.equal(rectsOverlap(BOX, partial), true);
});

test('框选：连线两端都在框里才被 contain 选中；穿过框也算 intersect 选中', () => {
  const inside = rectBetween({ x: 0, y: 0 }, { x: 400, y: 300 });
  assert.equal(rectSelectsSegment(50, 50, 350, 250, inside, 'contain'), true);
  assert.equal(rectSelectsSegment(50, 50, 900, 50, inside, 'contain'), false);
  assert.equal(rectSelectsSegment(50, 50, 900, 50, inside, 'intersect'), true);
});

test('点节点：普通点击只留它，Ctrl 加选，Ctrl+Shift 反选，Shift 加选（NX-PG ControllerEntityClickSelectAndMove）', () => {
  const cur = { nodes: ['a'], links: [] };
  assert.deepEqual(applyClickSelection(cur, 'b', { ctrl: false, shift: false }), { nodes: ['b'], links: [] });
  assert.deepEqual(applyClickSelection(cur, 'b', { ctrl: true, shift: false }), { nodes: ['a', 'b'], links: [] });
  assert.deepEqual(applyClickSelection(cur, 'b', { ctrl: false, shift: true }), { nodes: ['a', 'b'], links: [] });
  assert.deepEqual(applyClickSelection(cur, 'b', { ctrl: true, shift: true }), { nodes: ['a', 'b'], links: [] });
  // 反选：已选中的再点一次就去掉。
  assert.deepEqual(applyClickSelection({ nodes: ['a', 'b'], links: [] }, 'a', { ctrl: true, shift: true }), { nodes: ['b'], links: [] });
});

test('框选合并：Ctrl = 交叉选择，Shift = 只加不清，普通 = 整体替换（NX-PG rectangleSelectEngine）', () => {
  const cur = { nodes: ['a'], links: [] };
  const hit = { nodes: ['b'], links: [] };
  assert.deepEqual(mergeSelection(cur, hit, { ctrl: false, shift: false }), { nodes: ['b'], links: [] });
  assert.deepEqual(mergeSelection(cur, hit, { ctrl: false, shift: true }), { nodes: ['a', 'b'], links: [] });
  // 交叉：b 不在 cur 里 → 加进去；a 在 cur 里 → 去掉。
  assert.deepEqual(mergeSelection(cur, { nodes: ['a', 'b'], links: [] }, { ctrl: true, shift: false }), { nodes: ['b'], links: [] });
});

test('框选优先级：选中了节点就不再选连线（NX-PG 的 Entity > Edge）', () => {
  const nodes = [
    { key: 'n1', x: 100, y: 100, width: 200, height: 52 },
    { key: 'n2', x: 600, y: 100, width: 200, height: 52 },
  ];
  const links = [{ id: 'l1', from: 'n1', to: 'n2' }];
  // 框住 n1 → 只选节点。
  const hitOne = pickByRect(nodes, links, rectBetween({ x: 0, y: 0 }, { x: 400, y: 300 }), 'contain');
  assert.deepEqual(hitOne.nodes, ['n1']);
  assert.deepEqual(hitOne.links, []);
  // 框里没有节点但压到连线 → 选连线。
  const hitLink = pickByRect(nodes, links, rectBetween({ x: 320, y: 120 }, { x: 580, y: 140 }), 'intersect');
  assert.deepEqual(hitLink.nodes, []);
  assert.deepEqual(hitLink.links, ['l1']);
});

test('常量照 NX-PG：右键位移阈值 5px、Shift 单轴锁阈值 3（世界单位）', () => {
  assert.equal(CLICK_THRESHOLD_PX, 5);
  assert.equal(AXIS_LOCK_THRESHOLD, 3);
});

test('框选的两点 → 矩形 + 语义', () => {
  const r = rectSelectionOf(300, 200, 100, 50);
  assert.equal(r.mode, 'contain');
  assert.deepEqual(r.box, { x: 100, y: 50, width: 200, height: 150 });
});
