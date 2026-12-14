// quick（快速响应）字段的契约：模板渲染、值归一、历史轮次、类型推断。
//
// 这一组只测**共享层**（src/shared/fields/quick + core 的推断/行为）——
// 浏览器里的两栏与流式由 tests/web-quick.mjs 端到端钉住。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  QUICK_SCHEMA, QUICK_MAX_TURNS, blankDoc, formatQuick, hasInputPlaceholder,
  makeTurn, parseQuick, quickHasContent, quickSummary, renderPromptTemplate,
} = await import('../../src/shared/fields/quick/index.ts');
const { inferFieldType } = await import('../../src/core/fields/policy.ts');
const { behaviorOf } = await import('../../src/core/fields/registry.ts');

test('模板：{{input}} / {{text}} / {{正文}} 都换成正文，出现几次换几次', () => {
  assert.equal(renderPromptTemplate('译成中文：{{input}}', 'Hello'), '译成中文：Hello');
  assert.equal(renderPromptTemplate('{{text}} → {{text}}', 'x'), 'x → x');
  assert.equal(renderPromptTemplate('{{ 正文 }}', '你好'), '你好');
});

test('模板：认不出的占位符原样留着（用户可能只是写了花括号）', () => {
  assert.equal(renderPromptTemplate('{{foo}} {{input}}', 'A'), '{{foo}} A');
});

test('模板：没写占位符时正文接在后面（空一行），空模板就只给正文', () => {
  assert.equal(renderPromptTemplate('翻成英文', 'Hello'), '翻成英文\n\nHello');
  assert.equal(renderPromptTemplate('', 'Hello'), 'Hello');
  assert.equal(renderPromptTemplate('   ', 'Hello'), 'Hello');
});

test('hasInputPlaceholder 只认三种写法', () => {
  assert.equal(hasInputPlaceholder('x {{input}}'), true);
  assert.equal(hasInputPlaceholder('x {{text}}'), true);
  assert.equal(hasInputPlaceholder('x {{正文}}'), true);
  assert.equal(hasInputPlaceholder('x {{input2}}'), false);
  assert.equal(hasInputPlaceholder('没有占位符'), false);
});

test('parseQuick：坏输入不抛，一律给空文档', () => {
  for (const bad of [null, undefined, '', '   ', 42, [], 'not json', '{bad json']) {
    const doc = parseQuick(bad);
    assert.equal(doc.schema, QUICK_SCHEMA);
    assert.deepEqual(doc.turns, []);
    assert.equal(doc.status, 'idle');
  }
});

test('parseQuick：字符串形态的 JSON 也认（导入包 / CLI 写入）', () => {
  const doc = parseQuick(JSON.stringify({ prompt: 'p {{input}}', turns: [{ input: 'a', output: 'b', status: 'done' }] }));
  assert.equal(doc.prompt, 'p {{input}}');
  assert.equal(doc.turns.length, 1);
  assert.equal(doc.turns[0].output, 'b');
});

test('parseQuick：存下来的 streaming 读时收成 error（没有请求还在跑）', () => {
  assert.equal(parseQuick({ status: 'streaming', output: '半截' }).status, 'error');
  assert.equal(parseQuick({ status: 'streaming', turns: [{ input: 'a', status: 'streaming' }] }).turns[0].status, 'error');
});

test('parseQuick：空轮次（没输入没输出没错误）被丢掉；历史上限截断到最近的', () => {
  const doc = parseQuick({ turns: [{ input: '', output: '' }, { input: 'a', output: 'b', status: 'done' }] });
  assert.equal(doc.turns.length, 1);
  const many = parseQuick({ turns: Array.from({ length: QUICK_MAX_TURNS + 20 }, (_, i) => ({ input: `q${i}`, output: `a${i}`, status: 'done' })) });
  assert.equal(many.turns.length, QUICK_MAX_TURNS);
  assert.equal(many.turns[many.turns.length - 1].input, `q${QUICK_MAX_TURNS + 19}`);
});

test('quickHasContent：空文档不算内容，写提示词 / 有历史都算', () => {
  assert.equal(quickHasContent(blankDoc()), false);
  assert.equal(quickHasContent(parseQuick({ prompt: '只写了提示词' })), true);
  assert.equal(quickHasContent(parseQuick({ turns: [{ input: 'a', output: 'b' }] })), true);
});

test('摘要与格式化：讲清提示词和历史条数', () => {
  const doc = parseQuick({ prompt: '翻成英文', turns: [{ input: '你好', output: 'Hello', status: 'done' }] });
  assert.match(quickSummary(doc), /翻成英文/);
  assert.match(quickSummary(doc), /1 条历史/);
  const lines = formatQuick(doc);
  assert.match(lines[0], /1 条历史/);
  assert.ok(lines.some((l) => l.includes('Hello')));
});

test('makeTurn：没给 id 时自动生成，给了就用给的', () => {
  assert.match(makeTurn().id, /^t/);
  assert.equal(makeTurn({ id: 'fixed' }).id, 'fixed');
});

test('类型推断：quick 文档登记成 quick 字段，普通对象仍是结构清单/文本', () => {
  assert.equal(inferFieldType({ schema: QUICK_SCHEMA, prompt: '', turns: [] }), 'quick');
  assert.equal(inferFieldType({ prompt: 'p', turns: [] }), 'quick');
  assert.equal(inferFieldType(JSON.stringify({ schema: QUICK_SCHEMA })), 'quick');
  // 普通对象 / 字符串都不该被误认成 quick（数组里的行对象仍走 entrylist）
  assert.equal(inferFieldType({ name: '张三', age: 3 }), 'text');
  assert.equal(inferFieldType([{ name: '张三' }, { name: '李四' }]), 'entrylist');
  assert.equal(inferFieldType('hello'), 'text');
});

test('字段行为：coerce 归一、空值给 null、敏感判定为否', () => {
  const b = behaviorOf('quick');
  const def = { key: 'k', label: '翻译', type: 'quick', prompt: '译：{{input}}' };
  const doc = b.coerce(def, { input: 'Hello', output: '你好', status: 'done', turns: [] });
  assert.equal(doc.schema, QUICK_SCHEMA);
  assert.equal(doc.prompt, '译：{{input}}', '值里没写提示词时用字段定义上的');
  assert.equal(b.coerce(def, blankDoc()), null, '空文档不落一行空壳');
  assert.equal(b.sensitive(def), false);
  assert.equal(b.cell, false, 'quick 不是表格单元格类型');
});
