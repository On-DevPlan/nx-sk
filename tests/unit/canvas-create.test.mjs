// 任务 #89：画布「新建节点」的几何单测。
//
// 钉的是三件事（口径一律以 NX-PG 的 StageNodeAdder 为准）：
//   1. 双击空白建节点：新节点**以点击点为中心**（moveTo(location - size/2)）；
//   2. 方向建节点：NX-PG 那套「先算落点、再对齐修正」的最终位置；
//   3. 占位标题与距离常量：跟 NX-PG 的 Settings.autoNamerTemplate / 常量 100 一致。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  centeredNodePosition, directionNodePosition, CREATE_DISTANCE, NEW_NODE_PLACEHOLDER,
} = await import('../../src/shared/canvasCreate.ts');
const { NODE_WIDTH, NODE_HEIGHT } = await import('../../src/shared/canvasLayout.ts');

const ANCHOR = { x: 100, y: 200, width: NODE_WIDTH, height: NODE_HEIGHT };

test('双击空白建节点：以点击点为中心（NX-PG 的 moveTo(location - size/2)）', () => {
  const p = centeredNodePosition(500, 400);
  assert.equal(p.x, 500 - NODE_WIDTH / 2);
  assert.equal(p.y, 400 - NODE_HEIGHT / 2);
  // 还原回去：节点的中心就是点击点。
  assert.equal(p.x + NODE_WIDTH / 2, 500);
  assert.equal(p.y + NODE_HEIGHT / 2, 400);
});

test('双击建节点：坐标取整（布局是整数格）', () => {
  const p = centeredNodePosition(500.4, 400.6);
  assert.equal(p.x, Math.round(500.4 - NODE_WIDTH / 2));
  assert.equal(p.y, Math.round(400.6 - NODE_HEIGHT / 2));
  assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
});

test('方向建节点：距离常量与占位标题照 NX-PG', () => {
  assert.equal(CREATE_DISTANCE, 100);
  assert.equal(NEW_NODE_PLACEHOLDER, '...');
});

test('方向建节点 · 上：新节点贴在锚点正上方（左边缘对齐，底边贴住锚点顶边）', () => {
  const p = directionNodePosition(ANCHOR, 'up');
  assert.equal(p.x, ANCHOR.x);
  assert.equal(p.y, ANCHOR.y - NODE_HEIGHT);
});

test('方向建节点 · 下：新节点贴在锚点正下方（左边缘对齐，顶边贴住锚点底边）', () => {
  const p = directionNodePosition(ANCHOR, 'down');
  assert.equal(p.x, ANCHOR.x);
  assert.equal(p.y, ANCHOR.y + ANCHOR.height);
});

test('方向建节点 · 左：新节点上边缘与锚点对齐，中心离锚点左边缘 100 个单位', () => {
  const p = directionNodePosition(ANCHOR, 'left');
  assert.equal(p.y, ANCHOR.y);
  assert.equal(p.x + NODE_WIDTH / 2, ANCHOR.x - CREATE_DISTANCE);
});

test('方向建节点 · 右：新节点左上角落在锚点的 rightTop', () => {
  const p = directionNodePosition(ANCHOR, 'right');
  assert.equal(p.x, ANCHOR.x + ANCHOR.width);
  assert.equal(p.y, ANCHOR.y);
});

test('方向建节点 · 上：底边正好贴住锚点顶边（不留缝）', () => {
  const p = directionNodePosition(ANCHOR, 'up');
  assert.equal(p.y + NODE_HEIGHT, ANCHOR.y);
});

test('方向建节点 · 下：顶边正好贴住锚点底边（不留缝）', () => {
  const p = directionNodePosition(ANCHOR, 'down');
  assert.equal(p.y, ANCHOR.y + ANCHOR.height);
});

test('方向建节点 · 左：新节点右边缘正好贴住锚点左边缘（NODE_WIDTH=200 时）', () => {
  const p = directionNodePosition(ANCHOR, 'left');
  assert.equal(p.x + NODE_WIDTH, ANCHOR.x);
});
