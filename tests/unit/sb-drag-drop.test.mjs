// 侧栏拖拽排序落点判定（#175）：三区阈值 / 越界兜底 / 让位起点。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { resolveDrop, makeWayFrom } = await import('../../src/web/frontend/components/appSidebar/sbDragDrop.ts');

// 三行等高的行（按视觉顺序），top 是拖拽开始时的布局几何。
const rows = [
  { id: 'a', top: 100, height: 20 },
  { id: 'b', top: 120, height: 20 },
  { id: 'c', top: 140, height: 24 },
];

test('resolveDrop 三区：上 30% before / 中间 inside / 下 30% after', () => {
  assert.deepEqual(resolveDrop(rows, 101), { index: 0, zone: 'before' });
  assert.deepEqual(resolveDrop(rows, 105), { index: 0, zone: 'before' }); // 0.25 < 0.3
  assert.deepEqual(resolveDrop(rows, 106), { index: 0, zone: 'inside' }); // 0.3 起 inside
  assert.deepEqual(resolveDrop(rows, 113), { index: 0, zone: 'inside' }); // 0.65
  assert.deepEqual(resolveDrop(rows, 115), { index: 0, zone: 'after' }); // 0.75 > 0.7
  assert.deepEqual(resolveDrop(rows, 119), { index: 0, zone: 'after' });
  // 最后一行高度不同也按自己的高度算比例
  assert.deepEqual(resolveDrop(rows, 142), { index: 2, zone: 'before' });
  assert.deepEqual(resolveDrop(rows, 152), { index: 2, zone: 'inside' });
  assert.deepEqual(resolveDrop(rows, 162), { index: 2, zone: 'after' });
});

test('resolveDrop 越界：高于第一行落第一行 before，低于最后一行落最后一行 after', () => {
  assert.deepEqual(resolveDrop(rows, 20), { index: 0, zone: 'before' });
  assert.deepEqual(resolveDrop(rows, 900), { index: 2, zone: 'after' });
  assert.equal(resolveDrop([], 100), null);
});

test('makeWayFrom：before 从目标行起、after 从下一行起、inside 不让位', () => {
  assert.equal(makeWayFrom(1, 'before'), 1);
  assert.equal(makeWayFrom(1, 'after'), 2);
  assert.equal(makeWayFrom(1, 'inside'), -1);
  // after 落在最后一行：返回 rows.length（循环不执行 = 没有行需要让位）
  assert.equal(makeWayFrom(2, 'after'), 3);
});
