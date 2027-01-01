// 文档块投影（任务 #216，src/shared/docBlocks.ts）：文档视图 → 卡片视图的合并规则。
// 钉住 owner 给的例子与列表/代码/图片/链接的 md 输出。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DOC_STYLE_LABELS, docBlockMd, docBlocksToMarkdown, docCheckedOf, docNextStyle, docOrderedNumbers,
  docStyleFieldType, docStyleOf, isDocBlockDef, projectCardNodes, parsePastedBlocks, mdShortcutOf,
  escapeMdText, docIndentOf, DOC_MERGE_PREFIX, DOC_MAX_INDENT,
} from '../../src/shared/docBlocks.ts';

const def = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const node = (key, type, parent = null, sort = 0) => ({
  key, kind: 'field', type, label: key, parent, sort, depth: 0,
});

test('owner 例子：a 文本 + b 文本 + quickask + 文本 + 图片 → 卡片视图 3 块（md / quick / md）', () => {
  const defs = [
    def('k1', '文本', 'text', { docStyle: 'p' }),
    def('k2', '文本', 'text', { docStyle: 'p' }),
    def('kq', '快速响应', 'quick'),
    def('k4', '文本', 'text', { docStyle: 'p' }),
    def('k5', '图片', 'file', { docStyle: 'image' }),
  ];
  const structure = [
    node('k1', 'text', null, 0), node('k2', 'text', null, 1), node('kq', 'quick', null, 2),
    node('k4', 'text', null, 3), node('k5', 'file', null, 4),
  ];
  const values = { k1: '文本行 a', k2: '文本行 b', k4: '文本行', k5: ['f_img1'] };
  const out = projectCardNodes(structure, defs, values, (id) => (id === 'f_img1' ? { name: '截图.png' } : undefined));
  assert.equal(out.length, 3, '应为 3 块：合并 md + quick + 合并 md');
  assert.equal(out[0].key, `${DOC_MERGE_PREFIX}k1`);
  assert.equal(out[0].props.docMerge, true);
  assert.equal(out[0].props.markdown, '文本行 a\n\n文本行 b');
  assert.deepEqual(out[0].props.sourceKeys, ['k1', 'k2']);
  assert.equal(out[1].key, 'kq', '特殊字段单独映射成自己的块');
  assert.equal(out[2].props.markdown, '文本行\n\n![截图.png](f_img1)');
  assert.deepEqual(out[2].props.sourceKeys, ['k4', 'k5']);
});

test('列表 / 待办 / 代码 / 引用 / 标题 / 分割线 / 链接合并成 md', () => {
  const defs = [
    def('h', '标题 1', 'text', { docStyle: 'h1' }),
    def('u1', '无序列表', 'text', { docStyle: 'ul' }),
    def('u2', '无序列表', 'text', { docStyle: 'ul' }),
    def('o1', '有序列表', 'text', { docStyle: 'ol' }),
    def('o2', '有序列表', 'text', { docStyle: 'ol' }),
    def('t1', '待办', 'text', { docStyle: 'todo' }),
    def('t2', '待办', 'text', { docStyle: 'todo', docChecked: true }),
    def('q', '引用', 'text', { docStyle: 'quote' }),
    def('d', '分割线', 'text', { docStyle: 'divider' }),
    def('c', '代码', 'text', { docStyle: 'code' }),
    def('l', '链接', 'text', { docStyle: 'link' }),
  ];
  const keys = defs.map((d) => d.key);
  const structure = keys.map((k, i) => node(k, d_type(defs[i]), null, i));
  function d_type(d) { return d.type; }
  const values = {
    h: '总标题', u1: '甲', u2: '乙', o1: '一', o2: '二', t1: '未做', t2: '已做', q: '引一句',
    d: '', c: 'const a = 1;\nconst b = 2;', l: 'https://example.com/x',
  };
  const out = projectCardNodes(structure, defs, values, undefined);
  assert.equal(out.length, 1);
  const md = out[0].props.markdown;
  assert.match(md, /^# 总标题/);
  assert.match(md, /- 甲\n- 乙/);
  assert.match(md, /1\. 一\n2\. 二/);
  assert.match(md, /- \[ \] 未做\n- \[x\] 已做/);
  assert.match(md, /> 引一句/);
  assert.match(md, /\n---\n/);
  assert.match(md, /```\nconst a = 1;\nconst b = 2;\n```/);
  assert.match(md, /\[https:\/\/example\.com\/x\]\(https:\/\/example\.com\/x\)/);
});

test('单个文档块也合并成只读 md；空文档块不产出空合并块；普通字段不合并', () => {
  const defs = [
    def('d1', '文本', 'text', { docStyle: 'p' }),
    def('plain', '普通文本', 'text'),
  ];
  const structure = [node('d1', 'text', null, 0), node('plain', 'text', null, 1)];
  const out = projectCardNodes(structure, defs, { d1: '独句', plain: '卡片字段' });
  assert.equal(out.length, 2);
  assert.equal(out[0].props.docMerge, true);
  assert.equal(out[0].props.markdown, '独句');
  assert.equal(out[1].key, 'plain');
  assert.equal(out[1].props, undefined, '普通字段原样输出，不合并');
  const empty = projectCardNodes([node('d1', 'text', null, 0)], [defs[0]], { d1: '' });
  assert.equal(empty.length, 0, '全是空文档块时不产出合并块');
});

test('纯函数口径：样式表 / 续块 / 有序编号 / 代码围栏 / 媒体字段类型', () => {
  assert.equal(docStyleOf(def('a', 'x', 'text', { docStyle: 'ul' })), 'ul');
  assert.equal(docStyleOf(def('a', 'x', 'text', { docStyle: 'nope' })), null);
  assert.equal(isDocBlockDef(def('a', 'x', 'text')), false);
  assert.equal(docStyleFieldType('image'), 'file');
  assert.equal(docStyleFieldType('attachment'), 'file');
  assert.equal(docStyleFieldType('p'), 'text');
  assert.equal(docNextStyle('ul'), 'ul');
  assert.equal(docNextStyle('h1'), 'p');
  assert.equal(docCheckedOf(def('t', '待办', 'text', { docStyle: 'todo', docChecked: true })), true);
  assert.equal(docNextStyle('todo'), 'todo');
  // 代码块内容里有 ``` 时围栏自动加长
  const fence = docBlockMd(def('c', '代码', 'text', { docStyle: 'code' }), 'a\n```\nb');
  assert.match(fence, /^````\na\n```\nb\n````$/);
  // 有序编号跳过空块，与 md 合并口径一致
  const defs = [def('o1', '有序', 'text', { docStyle: 'ol' }), def('o2', '有序', 'text', { docStyle: 'ol' })];
  const structure = [node('o1', 'text', null, 0), node('o2', 'text', null, 1)];
  assert.deepEqual([...docOrderedNumbers(structure, defs, { o1: 'x', o2: '' })].map(([k, n]) => [k, n]), [['o1', 1]]);
  assert.equal(docBlocksToMarkdown([{ def: defs[0], value: 'x' }]), '1. x');
  assert.ok(DOC_STYLE_LABELS.p);
});


test('多行粘贴按行首 markdown 前缀拆成不同样式的文档块（围栏代码保留多行）', () => {
  const raw = [
    '# 标题一', '- 无序甲', '- 无序乙', '1. 有序甲', '- [x] 已办', '- [ ] 未办',
    '> 引用一句', '---', '```js', 'const a = 1;', 'const b = 2;', '```', '普通一行', '', '   空行跳过',
  ].join('\n');
  const out = parsePastedBlocks(raw);
  assert.deepEqual(out.map((b) => b.style), [
    'h1', 'ul', 'ul', 'ol', 'todo', 'todo', 'quote', 'divider', 'code', 'p', 'p',
  ]);
  assert.equal(out[0].text, '标题一');
  assert.equal(out[4].checked, true);
  assert.equal(out[5].checked, false);
  assert.equal(out[8].text, 'const a = 1;\nconst b = 2;');
  assert.equal(out[10].text, '   空行跳过');
  assert.deepEqual(parsePastedBlocks('a\nb', 'ul').map((b) => [b.style, b.text]), [['ul', 'a'], ['ul', 'b']]);
  // 缩进列表：行首 2 空格 = 进一级，不再落到 fallback 变成字面段落
  // 缩进单位是**这段文本里最小的正缩进**：手写 md 2 空格 / 网页复制 4 空格 / Tab 都只进一级；
  // 写死 2 会让 4 空格的文本一次跳两级（评审第三轮 P2-4）。
  const four = parsePastedBlocks('- A\n    - A1\n        - A2');
  assert.deepEqual(four.map((b) => b.indent || 0), [0, 1, 2], '4 空格缩进只进一级');
  const tabbed = parsePastedBlocks('- B\n\t- B1');
  assert.deepEqual(tabbed.map((b) => b.indent || 0), [0, 1], 'Tab 缩进按一级算');
  const flat2 = parsePastedBlocks('- C\n- D');
  assert.deepEqual(flat2.map((b) => b.indent || 0), [0, 0], '都不缩进时同层');
  const nested = parsePastedBlocks('- 一级\n  - 二级\n    - 三级\n  - [ ] 二级待办');
  assert.deepEqual(nested.map((b) => [b.style, b.text, b.indent || 0]), [
    ['ul', '一级', 0], ['ul', '二级', 1], ['ul', '三级', 2], ['todo', '二级待办', 1],
  ]);
});

test('Markdown 输入快捷语法：段落里敲 # / - / 1. / [] / > / --- / 围栏 → 目标块样式', () => {
  assert.deepEqual(mdShortcutOf('# '), { style: 'h1', text: '' });
  assert.deepEqual(mdShortcutOf('## '), { style: 'h2', text: '' });
  assert.deepEqual(mdShortcutOf('### '), { style: 'h3', text: '' });
  assert.deepEqual(mdShortcutOf('- '), { style: 'ul', text: '' });
  assert.deepEqual(mdShortcutOf('* '), { style: 'ul', text: '' });
  assert.deepEqual(mdShortcutOf('1. '), { style: 'ol', text: '' });
  assert.deepEqual(mdShortcutOf('[] '), { style: 'todo', text: '' });
  assert.deepEqual(mdShortcutOf('[ ] '), { style: 'todo', text: '' });
  assert.deepEqual(mdShortcutOf('> '), { style: 'quote', text: '' });
  assert.deepEqual(mdShortcutOf('! '), { style: 'callout', text: '' });
  assert.deepEqual(mdShortcutOf('---'), { style: 'divider', text: '' });
  assert.deepEqual(mdShortcutOf('```'), { style: 'code', text: '' });
  assert.equal(mdShortcutOf('a- '), null, '正文中间的前缀不触发');
  assert.equal(mdShortcutOf('文字'), null);
  assert.equal(mdShortcutOf('- 带内容'), null, '带内容的前缀不突然改样式');
  assert.equal(mdShortcutOf(''), null);
});

test('字面文本转义：合并成 md 时不把 # / - / * / [ ] 当成语法', () => {
  assert.equal(escapeMdText('# 注意'), '\\# 注意');
  assert.equal(escapeMdText('- 备注'), '\\- 备注');
  assert.equal(escapeMdText('*重点*'), '\\*重点\\*');
  assert.equal(escapeMdText('a[b]'), 'a\\[b\\]');
  assert.equal(escapeMdText('1. 项'), '1\\. 项', '有序列表转义点号（\\1 不是合法转义，反斜杠会显示出来）');
  assert.equal(escapeMdText('普通一句'), '普通一句');
  // 段落块必须真的走转义：只测 escapeMdText 会漏掉「docBlockMd 的 p 落到 default 返回原文」
  // 这条路径（评审第二轮实测：卡片合并块里 `# 注意` 被当成标题渲染，h1 计数 1）。
  assert.equal(docBlockMd(def('a', '文本', 'text', { docStyle: 'p' }), '# 注意'), '\\# 注意');
  assert.equal(docBlockMd(def('a', '文本', 'text', { docStyle: 'p' }), '- 备注'), '\\- 备注');
  assert.equal(docBlockMd(def('a', '文本', 'text', { docStyle: 'p' }), '普通一句'), '普通一句');
});

test('列表缩进：docIndentOf 收口 0~3，嵌套 md 每级两空格、有序列表每级独立编号', () => {
  assert.equal(DOC_MAX_INDENT, 3);
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul' })), 0);
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul', docIndent: 2 })), 2);
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul', docIndent: 99 })), 3, '超上限收口成 3');
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul', docIndent: -2 })), 0, '负数收口成 0');
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul', docIndent: 'x' })), 0, '脏值收口成 0');
  assert.equal(docIndentOf(def('a', 'x', 'text', { docStyle: 'ul', docIndent: 1.9 })), 1, '小数截断');

  const defs = [
    def('u1', '无序列表', 'text', { docStyle: 'ul' }),
    def('u2', '无序列表', 'text', { docStyle: 'ul', docIndent: 1 }),
    def('u3', '无序列表', 'text', { docStyle: 'ul', docIndent: 2 }),
    def('t1', '待办', 'text', { docStyle: 'todo', docIndent: 1, docChecked: true }),
  ];
  const md = docBlocksToMarkdown([
    { def: defs[0], value: '一级' },
    { def: defs[1], value: '二级' },
    { def: defs[2], value: '三级' },
    { def: defs[3], value: '二级待办' },
  ]);
  assert.equal(md, '- 一级\n  - 二级\n    - 三级\n  - [x] 二级待办', '嵌套列表用缩进表达层级');

  // 有序列表：每级独立编号，升级后重新从 1 开始
  const olDefs = [
    def('o1', '有序列表', 'text', { docStyle: 'ol' }),
    def('o2', '有序列表', 'text', { docStyle: 'ol' }),
    def('o3', '有序列表', 'text', { docStyle: 'ol', docIndent: 1 }),
    def('o4', '有序列表', 'text', { docStyle: 'ol', docIndent: 1 }),
    def('o5', '有序列表', 'text', { docStyle: 'ol' }),
  ];
  const olMd = docBlocksToMarkdown(olDefs.map((d, i) => ({ def: d, value: ['甲', '乙', '子一', '子二', '丙'][i] })));
  // 有序列表的子项要缩进到父项内容列（`1. ` 宽 3）才算嵌套；2 空格会被 CommonMark
  // 当成同层懒续行，卡片里渲染成一张平表、序号 3/4 串行（评审实测）。
  assert.equal(olMd, '1. 甲\n2. 乙\n   1. 子一\n   2. 子二\n3. 丙', '每级缩进各自编号');
  // 文档视图里的序号：同一份口径
  const structure = olDefs.map((d, i) => node(d.key, 'text', null, i));
  const nums = docOrderedNumbers(structure, olDefs, { o1: '甲', o2: '乙', o3: '子一', o4: '子二', o5: '丙' });
  assert.deepEqual([...nums.entries()], [['o1', 1], ['o2', 2], ['o3', 1], ['o4', 2], ['o5', 3]]);
  // 段落不会被缩进（pad 只对列表类生效）
  assert.equal(docBlockMd(def('p1', '文本', 'text', { docStyle: 'p', docIndent: 2 }), '句子'), '句子');

  // 待办作为父项时，子列表只缩 2 列（`- ` 才是 marker，`[ ] ` 是 GFM 的正文）；
  // 写成 6 列会超出内容列，卡片里变成字面 `- [ ] 子`（评审第三轮 P1）。
  const todoMd = docBlocksToMarkdown([
    { def: def('t1', '待办', 'text', { docStyle: 'todo' }), value: '甲' },
    { def: def('t2', '待办', 'text', { docStyle: 'todo', docIndent: 1 }), value: '子' },
    { def: def('t3', '待办', 'text', { docStyle: 'todo', docIndent: 2 }), value: '孙' },
  ]);
  assert.equal(todoMd, '- [ ] 甲\n  - [ ] 子\n    - [ ] 孙', '待办嵌套每级 2 列');

  // 有序列表第 10 项起 marker 宽 4（`10. `），子项必须缩 4 列才算嵌套。
  const many = Array.from({ length: 12 }, (_, i) => ({
    def: def(`n${i}`, '有序列表', 'text', { docStyle: 'ol' }), value: `项${i + 1}`,
  }));
  many.splice(10, 0, { def: def('kid', '有序列表', 'text', { docStyle: 'ol', docIndent: 1 }), value: '子' });
  const manyMd = docBlocksToMarkdown(many);
  assert.ok(manyMd.includes('10. 项10\n    1. 子\n11. 项11'), `第 10 项的子项应缩 4 列（实际：${JSON.stringify(manyMd)}）`);
});

test('有序列表编号：缩进子列表与空块都不打断父级 ol（文档视图与合并 md 同口径）', () => {
  // ol 甲 → ul 子（缩进 1）→ ol 丙：子列表只重置自己这一层，丙仍然接在甲后面算 2；
  // 从 0 重置会让文档视图标 1、卡片渲染成 2（面板实测过的分叉）。
  const defs = [
    def('o1', '有序', 'text', { docStyle: 'ol' }),
    def('u1', '无序', 'text', { docStyle: 'ul', docIndent: 1 }),
    def('o2', '有序', 'text', { docStyle: 'ol' }),
    def('p1', '文本', 'text', { docStyle: 'p' }),
  ];
  const blocks = [
    { def: defs[0], value: '甲' }, { def: defs[1], value: '子' },
    { def: defs[2], value: '丙' }, { def: defs[3], value: '' },
  ];
  const md = docBlocksToMarkdown(blocks);
  assert.equal(md, '1. 甲\n   - 子\n2. 丙', `子列表不打断父级 ol（实际：${JSON.stringify(md)}）`);
  const structure = [node('o1', 'text', null, 0), node('u1', 'text', null, 1), node('o2', 'text', null, 2), node('p1', 'text', null, 3)];
  const nums = docOrderedNumbers(structure, defs, { o1: '甲', u1: '子', o2: '丙', p1: '' });
  assert.deepEqual([...nums.entries()], [['o1', 1], ['o2', 2]], '文档视图序号与 md 同口径：1 / 2');

  // 空块（无内容）既不占号也不打断：ol → 空 p → ol 是 1 / 2，不是 1 / 1
  const emptyMid = [
    { def: defs[0], value: '甲' }, { def: defs[3], value: '' }, { def: defs[2], value: '丙' },
  ];
  // 空块整块跳过，两个 ol 块拼接时仍按列表紧贴（单换行），编号已连续 → 2
  assert.equal(docBlocksToMarkdown(emptyMid), '1. 甲\n2. 丙');
  const numsEmpty = docOrderedNumbers(
    [node('o1', 'text', null, 0), node('p1', 'text', null, 1), node('o2', 'text', null, 2)],
    defs, { o1: '甲', p1: '', o2: '丙' },
  );
  assert.deepEqual([...numsEmpty.entries()], [['o1', 1], ['o2', 2]], '空块不打断编号：丙 = 2');

  // 分割线：value 为空、但 md 产物是 `---`，md 侧照常产出 chunk 并 reset。
  // 判空若只看 docLineText(value)，文档视图会跳过它、标成 2，而卡片渲染回 1（评审第三轮分叉）。
  const divDefs = [
    def('o1', '有序', 'text', { docStyle: 'ol' }),
    def('dv', '分割线', 'text', { docStyle: 'divider' }),
    def('o2', '有序', 'text', { docStyle: 'ol' }),
  ];
  const divMd = docBlocksToMarkdown([{ def: divDefs[0], value: '甲' }, { def: divDefs[1], value: '' }, { def: divDefs[2], value: '乙' }]);
  assert.equal(divMd, '1. 甲\n\n---\n\n1. 乙', '分割线把列表切开，乙重新从 1 开始');
  const divNums = docOrderedNumbers(
    [node('o1', 'text', null, 0), node('dv', 'text', null, 1), node('o2', 'text', null, 2)],
    divDefs, { o1: '甲', o2: '乙' },
  );
  assert.deepEqual([...divNums.entries()], [['o1', 1], ['o2', 1]], '分割线两侧各自编号（与卡片一致）');

  // 非文档字段（quick）是卡片投影的 run 边界：空值也算断点，不能因为「空」就跳过 reset。
  const qDefs = [
    def('o1', '有序', 'text', { docStyle: 'ol' }),
    def('qk', 'quickask', 'quick'),
    def('o2', '有序', 'text', { docStyle: 'ol' }),
  ];
  const qNums = docOrderedNumbers(
    [node('o1', 'text', null, 0), node('qk', 'quick', null, 1), node('o2', 'text', null, 2)],
    qDefs, { o1: '甲', o2: '乙' },
  );
  assert.deepEqual([...qNums.entries()], [['o1', 1], ['o2', 1]], '空 quick 也是边界：乙从 1 起');
  // 有值时同样是边界（口径不随空 / 非空变化）
  const qNums2 = docOrderedNumbers(
    [node('o1', 'text', null, 0), node('qk', 'quick', null, 1), node('o2', 'text', null, 2)],
    qDefs, { o1: '甲', qk: '有内容', o2: '乙' },
  );
  assert.deepEqual([...qNums2.entries()], [['o1', 1], ['o2', 1]], '有值 quick 也是边界');
});
