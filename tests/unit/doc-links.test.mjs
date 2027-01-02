// 任务 #218：文档模式的页面链接（@ 提及 / [[双链]] / 空格提问 / <nx-sk> 系统上下文包裹）。
//
// 钉住：
//   ① @ 提及的光标前探测（mentionQueryAt）：行首 / 中文后 / 空格后触发，邮箱不触发；
//   ② [[标题]] 解析：去重、trim、空标题忽略、过长不认；
//   ③ 文档提问任务：带「第 N 行附近」与附近内容；
//   ④ DSH 提示词层级：系统上下文在 <nx-sk> 块内（source 场景 / [[双链]]），用户要求在块外；
//   ⑤ 页面链接块：docStyle='ref' 走 reference 字段（docBlocks 投影 + 服务端 block-add 校验）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const {
  mentionQueryAt, findWikilinks, wikilinkTitles, buildDocAskTask, buildWikilinkDshPrompt,
  wrapSystemContext, refLocatorsOf,
} = await import('../../src/shared/docLinks.ts');
const {
  DOC_STYLES, DOC_REF_STYLES, DOC_STYLE_LABELS, docBlockMd, docStyleFieldType, docLineText,
} = await import('../../src/shared/docBlocks.ts');
const {
  fieldScenarioText, fieldScenarioBodyText, isWrappedSystemContext,
} = await import('../../src/shared/fieldScenario.ts');

test('mentionQueryAt：@ 在行首 / 空格后 / 中文后触发；邮箱 a@b 不触发；光标外不认', () => {
  assert.deepEqual(mentionQueryAt('@', 1), { start: 0, end: 1, query: '' });
  assert.deepEqual(mentionQueryAt('@项目', 3), { start: 0, end: 3, query: '项目' });
  assert.deepEqual(mentionQueryAt('看看 @部署', 6), { start: 3, end: 6, query: '部署' });
  assert.deepEqual(mentionQueryAt('看@部署 手册', 4), { start: 1, end: 4, query: '部署' });
  assert.equal(mentionQueryAt('user@example.com', 16), null, '邮箱样文本不触发');
  assert.equal(mentionQueryAt('abc @x', 3), null, '光标在 @ 之前不触发');
  assert.equal(mentionQueryAt('普通文本', 4), null);
  assert.deepEqual(mentionQueryAt('a @b c', 4), { start: 2, end: 4, query: 'b' });
});

test('findWikilinks / wikilinkTitles：去重、trim、跳过空与超长', () => {
  const text = '见 [[项目计划]] 与 [[ 部署 ]]；再来一次 [[项目计划]]；空 [[]] 与未闭合 [[x';
  const found = findWikilinks(text);
  assert.deepEqual(found.map((x) => x.title), ['项目计划', '部署', '项目计划']);
  assert.equal(found[0].raw, '[[项目计划]]');
  assert.deepEqual(wikilinkTitles(text), ['项目计划', '部署']);
  assert.deepEqual(findWikilinks('没有链接'), []);
  assert.deepEqual(findWikilinks(`[[${'长'.repeat(200)}]]`), [], '超长标题不认');
  assert.deepEqual(findWikilinks(null), []);
});

test('buildDocAskTask：第一行是问题，位置写明第几行附近，附近内容截断', () => {
  const task = buildDocAskTask({
    question: '这一段\n接下来怎么写？',
    entryId: 'e_1', entryTitle: '周报',
    line: 3, total: 8,
    nearby: ['上一句', '当前这一段的结尾', '下一块的标题'],
  });
  const lines = task.split('\n');
  assert.equal(lines[0], '文档提问：这一段 接下来怎么写？');
  assert.match(lines[1], /条目「周报」（e_1） 文档第 3 行附近（共 8 行）/);
  assert.match(task, /附近内容：上一句 \/ 当前这一段的结尾 \/ 下一块的标题/);
  assert.match(task, /nx-sk entry get e_1 --json/);
  const noNear = buildDocAskTask({ question: '只有问题', entryId: 'e_2', line: 1, total: 1 });
  assert.equal(noNear.includes('附近内容'), false);
});

test('buildWikilinkDshPrompt：系统上下文在 <nx-sk> 内，用户要求在块外；有 / 无子条目 id 都写清', () => {
  const withTarget = buildWikilinkDshPrompt({
    entryId: 'e_1', entryTitle: '项目', title: '部署方案', targetId: 'e_child',
    line: 2, total: 5, nearby: ['上下文'],
  });
  assert.match(withTarget, /^<nx-sk>\n/);
  const close = withTarget.indexOf('</nx-sk>');
  assert.ok(close > 0, '有 </nx-sk> 收尾');
  const sys = withTarget.slice(0, close);
  const user = withTarget.slice(close);
  assert.match(sys, /\[\[部署方案\]\]/);
  assert.match(sys, /子条目：id e_child/);
  assert.match(sys, /nx-sk entry get e_1 --json/);
  assert.match(sys, /文档第 2 行附近（共 5 行）/);
  assert.equal(sys.includes('用户要求'), false, '用户要求不应出现在系统上下文块里');
  assert.match(user, /用户要求（优先于系统上下文）/);
  assert.match(user, /e_child/);

  const noTarget = buildWikilinkDshPrompt({ entryId: 'e_1', title: '新页面', line: 1 });
  assert.match(noTarget, /子条目：尚未创建/);
  assert.match(noTarget, /nx-sk entry add --title "新页面" --parent e_1 --view-mode doc/);
  assert.match(noTarget.slice(noTarget.indexOf('</nx-sk>')), /请创建并补全 \[\[新页面\]\]/);
});

test('wrapSystemContext / refLocatorsOf：包裹与去重', () => {
  assert.equal(wrapSystemContext('内容'), '<nx-sk>\n内容\n</nx-sk>');
  assert.deepEqual(refLocatorsOf({ v: 1, refs: ['nx-sk://entry/e_1', 'nx-sk://entry/e_1', 'bad', 'https://x.test/a'] }),
    ['nx-sk://entry/e_1', 'https://x.test/a']);
  assert.deepEqual(refLocatorsOf('nx-sk://entry/e_2'), ['nx-sk://entry/e_2']);
  assert.deepEqual(refLocatorsOf(null), []);
});

test('页面链接块：docStyle=ref 走 reference 字段；md 投影输出链接；对象值不当文字', () => {
  assert.ok(DOC_STYLES.includes('ref'));
  assert.equal(DOC_REF_STYLES.has('ref'), true);
  assert.equal(DOC_STYLE_LABELS.ref, '页面链接');
  assert.equal(docStyleFieldType('ref'), 'reference');
  assert.equal(docStyleFieldType('p'), 'text');
  assert.equal(docLineText({ v: 1, refs: ['nx-sk://entry/e_1'] }), '', '对象值不返回 [object Object]');
  const def = { key: 'k', label: '页面链接', type: 'reference', docStyle: 'ref' };
  assert.equal(docBlockMd(def, { v: 1, refs: ['nx-sk://entry/e_1'] }), '[nx-sk://entry/e_1](nx-sk://entry/e_1)');
  assert.equal(docBlockMd(def, { v: 1, refs: [] }), '', '空引用不产出 md');
});

test('source 业务场景包在 <nx-sk> 里；其它类型不包；正文导出不带包裹', () => {
  const src = fieldScenarioText({ entryId: 'e_1', key: 'f_s', label: '原始资料', type: 'source' }, { value: [] });
  assert.match(src, /^<nx-sk>\n/);
  assert.match(src, /\n<\/nx-sk>$/);
  assert.equal(isWrappedSystemContext({ type: 'source' }), true);
  assert.equal(isWrappedSystemContext({ type: 'source', sensitive: true }), false);
  const body = fieldScenarioBodyText({ entryId: 'e_1', key: 'f_s', label: '原始资料', type: 'source' }, { value: [] });
  assert.equal(body.startsWith('<nx-sk>'), false);
  assert.match(body, /nx-sk 字段业务场景「原始资料」/);
  const text = fieldScenarioText({ entryId: 'e_1', key: 'f_t', label: '备注', type: 'text' }, { value: 'x' });
  assert.equal(text.includes('<nx-sk>'), false, '非 source 类型不包 <nx-sk>');
});

test('服务端 block-add / block-set：页面链接块必须挂在 reference 字段上，值形状是 { v, refs }', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nx-sk-doclinks-'));
  process.env.NX_SK_HOME = dir;
  process.env.NX_SK_STORE = join(dir, 'store.json');
  process.env.NX_SK_STORE_DB = join(dir, 'nxsk.db');
  const { addEntry, getEntry } = await import('../../src/modules/entries/crud.ts');
  const { addEntryBlock, setEntryBlock } = await import('../../src/modules/entries/blocks.ts');
  const created = await addEntry({ title: '文档页面链接', 'view-mode': 'doc' });
  const target = await addEntry({ title: '被链接的页面' });
  const loc = `nx-sk://entry/${target.id}`;
  const added = await addEntryBlock(created.id, {
    name: '页面链接', type: 'reference', 'doc-style': 'ref',
    value: { v: 1, refs: [loc] },
  });
  const key = added.added.key;
  const got = await getEntry(created.id);
  const node = got.structure.find((x) => x.key === key);
  assert.equal(node.type, 'reference');
  const def = got.entryFields.find((x) => x.key === key);
  assert.equal(def.docStyle, 'ref');
  assert.deepEqual(got.values[key], { v: 1, refs: [loc] });
  // text 字段不能挂 ref 样式（服务端硬约束）
  await assert.rejects(
    () => addEntryBlock(created.id, { name: '错', type: 'text', 'doc-style': 'ref' }),
    /reference 字段/,
  );
  // set 一样校验：reference 字段挂 p 样式会被拒
  await assert.rejects(
    () => setEntryBlock(created.id, { key, 'doc-style': 'p' }),
    /只适用于 text 字段/,
  );
});
