// 拖拽协议的单元测试：**拖拽关系**写在载荷与接受条件里，这里逐条钉住。
//
// 为什么单测协议而不只靠浏览器：浏览器能证明「拖起来了」，但证明不了
// 「载荷带了字段类型」「落点按类型过滤」「同组不重复触发跨组移动」这些规则。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { accepts, payloadId } = await import('../../src/web/frontend/dnd/payload.ts');

const field = (key, type, from) => ({ kind: 'field', key, type, from });
const group = (id, index = 0) => ({ kind: 'group', id, index });

test('载荷带齐「谁、从哪来、是什么类型」', () => {
  const p = field('m1', 'md', 'g1');
  assert.equal(p.kind, 'field');
  assert.equal(p.key, 'm1');
  assert.equal(p.type, 'md');
  assert.equal(p.from, 'g1');
  assert.equal(payloadId(p), 'field:m1');
  assert.equal(payloadId(group('g1', 2)), 'group:g1');
});

test('接受条件按载荷 kind 过滤', () => {
  assert.equal(accepts({ kind: 'field' }, field('a', 'text', null)), true);
  assert.equal(accepts({ kind: 'field' }, group('g1')), false);
  assert.equal(accepts({ kind: 'group' }, group('g1')), true);
  assert.equal(accepts(undefined, field('a', 'text', null)), true, '不写条件 = 全收');
});

test('接受条件按字段类型过滤（不同字段类型的关系由这里表达）', () => {
  const onlyText = { kind: 'field', types: ['text', 'textarea'] };
  assert.equal(accepts(onlyText, field('a', 'text', 'g1')), true);
  assert.equal(accepts(onlyText, field('m', 'md', 'g1')), false);
  assert.equal(accepts(onlyText, field('t', 'table', 'g1')), false);
});

test('接受条件可以是函数：表达「只接来自别处的」（同组不重复触发跨组移动）', () => {
  const crossGroupOnly = (p) => p.kind === 'field' && p.from !== 'g1';
  assert.equal(accepts(crossGroupOnly, field('a', 'text', 'g2')), true);
  assert.equal(accepts(crossGroupOnly, field('a', 'text', 'g1')), false, '同组移动归插入排序管');
  assert.equal(accepts(crossGroupOnly, group('g1')), false);
});

test('平铺区只接「本来有组」的字段', () => {
  const toFlat = (p) => p.kind === 'field' && p.from !== null;
  assert.equal(accepts(toFlat, field('a', 'text', 'g1')), true);
  assert.equal(accepts(toFlat, field('a', 'text', null)), false, '已经在平铺区的不必再拖');
  assert.equal(accepts(toFlat, group('g1')), false, '平铺区不是一组，拖面板进来没有意义');
});
