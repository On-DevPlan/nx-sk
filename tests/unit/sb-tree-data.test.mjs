// 侧栏数据整理（#175 从 index.tsx 拆出）：展开态落盘。
// 任务 #205：行副标题（小字路径 + 更新时间）已去掉。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { loadExpandedKeys, SB_EXP_KEY } = await import('../../src/web/frontend/components/appSidebar/sbTreeData.ts');

test('loadExpandedKeys：没落过盘 / 坏数据 → null；落盘空数组 → []（与没落过盘区分）', () => {
  const store = new Map();
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  try {
    assert.equal(loadExpandedKeys(), null, '从没落过盘应返回 null（调用方据此默认全展开）');
    store.set(SB_EXP_KEY, '[]');
    assert.deepEqual(loadExpandedKeys(), [], '落盘空数组应原样返回（用户主动收起全部）');
    store.set(SB_EXP_KEY, JSON.stringify(['a', 'b']));
    assert.deepEqual(loadExpandedKeys(), ['a', 'b']);
    store.set(SB_EXP_KEY, '{bad json');
    assert.equal(loadExpandedKeys(), null, '坏 JSON 当没落过盘');
    globalThis.localStorage = { getItem: () => { throw new Error('denied'); } };
    assert.equal(loadExpandedKeys(), null, '隐私模式读不到当没落过盘');
  } finally {
    if (had) globalThis.localStorage = prev; else delete globalThis.localStorage;
  }
});
