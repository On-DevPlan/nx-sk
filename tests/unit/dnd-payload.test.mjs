// 拖拽协议的单元测试（v12）：载荷只有一种——**块**，用 `container` 区分有没有孩子。
//
// 为什么单测协议而不只靠浏览器：浏览器能证明「拖起来了」，但证明不了
// 「落点按容器/叶子过滤」「不接自己与自己的子孙」这些规则。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { accepts, payloadId, payloadKey } = await import('../../src/web/frontend/dnd/payload.ts');

const block = (key, { container = false, from = null } = {}) => ({ kind: 'block', key, container, from });

test('载荷带齐「谁、从哪来、是不是容器」', () => {
  const p = block('m1', { from: 'g1' });
  assert.equal(p.kind, 'block');
  assert.equal(p.key, 'm1');
  assert.equal(p.from, 'g1');
  assert.equal(payloadId(p), 'block:m1');
  assert.equal(payloadKey(p), 'm1');
  assert.equal(payloadId(block('col1', { container: true })), 'block:col1');
});

test('接受条件按容器/叶子过滤', () => {
  assert.equal(accepts({ container: false }, block('a')), true);
  assert.equal(accepts({ container: false }, block('col', { container: true })), false);
  assert.equal(accepts({ container: true }, block('col', { container: true })), true);
  assert.equal(accepts(undefined, block('a')), true, '不写条件 = 全收');
});

test('接受条件可以是函数：表达「不接自己与自己的子孙」', () => {
  const notSelf = (p) => p.key !== 'a';
  assert.equal(accepts(notSelf, block('b')), true);
  assert.equal(accepts(notSelf, block('a')), false);
});
