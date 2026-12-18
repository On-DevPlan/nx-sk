// 值的「同一份」判据（src/shared/json.ts）：任务 #110 的根因所在。
//
// 背景：服务端写入时每个字段类型都会过一遍自己的归一（coerce），归一会**重排对象的键**
// 并丢掉没填的键；面板手里那份是它自己写的形状。两份语义一样、键序不同的 JSON，
// 逐字比较会判成「有改动」——脏值永远清不掉，自动保存就成了一条 endless 的 PATCH 链
// （右下角「已保存 N 处改动」源源不断冒出来）。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { sameValue, stableStringify } = await import('../../src/shared/json.ts');
const { parseQuick, makeTurn } = await import('../../src/shared/fields/quick/index.ts');

test('稳定序列化：对象的键按字典序排，数组保序', () => {
  assert.equal(stableStringify({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(stableStringify({ a: 2, b: 1 }), '{"a":2,"b":1}');
  assert.equal(stableStringify([{ b: 1, a: 2 }]), '[{"a":2,"b":1}]');
  assert.equal(stableStringify(['b', 'a']), '["b","a"]');
});

test('稳定序列化：undefined 的键丢掉（同 JSON.stringify），数组里的 undefined 记 null', () => {
  assert.equal(stableStringify({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(stableStringify([undefined]), '[null]');
  assert.equal(stableStringify(undefined), 'undefined');
  assert.equal(stableStringify(null), 'null');
});

test('同一份：键序不同的两份 JSON 算同一份', () => {
  assert.equal(sameValue({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
  assert.equal(sameValue({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }), true);
  assert.equal(sameValue([{ a: 1, b: 2 }], [{ b: 2, a: 1 }]), true);
});

test('同一份：内容不同 / 数组顺序不同 → 不同', () => {
  assert.equal(sameValue({ a: 1 }, { a: 2 }), false);
  assert.equal(sameValue([1, 2], [2, 1]), false);
  assert.equal(sameValue({ a: 1 }, { a: 1, b: 2 }), false);
});

test('同一份：null 与 undefined 都算「没填」', () => {
  assert.equal(sameValue(null, undefined), true);
  assert.equal(sameValue(null, ''), true);
  assert.equal(sameValue('', 'x'), false);
});

test('quick：面板写出的值与服务端归一（parseQuick）后的值是同一份', () => {
  const turn = makeTurn({
    input: 'pluginrt',
    output: '译文…',
    status: 'done',
    prompt: '翻成中文：{{input}}',
    startedAt: '2026-12-18T13:00:00.000Z',
    finishedAt: '2026-12-18T13:00:05.000Z',
    provider: 'openai-compatible',
    model: 'deepseek-flash',
  });
  // 面板侧：buildDoc 的形状（键序 = 自己写的顺序）。
  const panelDoc = {
    ...parseQuick({}),
    prompt: '翻成中文：{{input}}',
    input: 'pluginrt',
    output: '译文…',
    status: 'done',
    turns: [turn],
    error: undefined,
    updatedAt: '2026-12-18T13:00:05.000Z',
  };
  // 服务端侧：coerce 走 parseQuick（键序被重排、没填的键被丢掉）。
  const serverDoc = parseQuick(panelDoc);
  assert.notEqual(JSON.stringify(panelDoc), JSON.stringify(serverDoc), '原始形状确实不同（这正是根因）');
  assert.equal(sameValue(panelDoc, serverDoc), true, '但语义上是同一份：脏值比较必须判为「没改」');
});
