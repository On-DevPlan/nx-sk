// 条目级扩展元数据（ext 字段）：**这一条**自己的版式与字段排序，落在库里。
//
// 钉的是语义：
//   - 每个非空白条目模板都自带 ext 字段（系统字段，像「原始资料」袋一样是结构的一部分）
//   - `entry update --layout` 写的是**这一条**的版式：同模板的另一条不受影响
//   - 版式与顺序都进 DB（重新读库还在）——不是内存里的临时状态
//   - `--clear-layout` 清回条目模板的默认编排
//   - ext 是系统字段：不进完整度、不欠用户一个「未填」
//   - 坏形状（手搓的脏 JSON）当场报错，不许悄悄存进去
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const E = await import('../../src/shared/fields/ext/index.ts');
const L = await import('../../src/shared/blockLayout.ts');
const templates = await import('../../src/modules/templates/service.ts');
const entries = await import('../../src/modules/entries/service.ts');
const { loadStore } = await import('../../src/core/store.ts');
const { FIELD_BEHAVIOR } = await import('../../src/core/fields/registry.ts');

/** 一份只有两个字段的模板：改版式好验证「只影响这一条」。 */
async function makeTemplate(id) {
  await templates.addTemplate({
    id,
    title: id,
    fields: [
      { key: 'a', label: '甲', type: 'text', group: 'g1' },
      { key: 'b', label: '乙', type: 'text', group: 'g1' },
    ],
    groups: [{ id: 'g1', title: '一组' }],
  });
}

const LAYOUT = {
  mode: 'grid',
  panels: ['g1'],
  groups: {
    g1: {
      collapsed: false,
      layouts: { lg: [{ i: 'b', x: 0, y: 0, w: 6, h: 8 }, { i: 'a', x: 6, y: 0, w: 6, h: 8 }] },
    },
  },
};

test('每个非空白条目模板都自带 ext 字段（系统字段，像原始资料袋一样是结构的一部分）', async () => {
  await makeTemplate('exttpl');
  const store = await loadStore();
  const sec = store.templates.find((t) => t.id === 'exttpl');
  const keys = sec.fields.map((f) => f.key);
  assert.ok(keys.includes('ext'), `模板应自带 ext 字段：${keys.join(',')}`);
  assert.ok(keys.includes('extGroup'), 'ext 字段要有自己的组（它是容器里的系统字段）');
  const ext = sec.fields.find((f) => f.key === 'ext');
  assert.equal(ext.type, 'ext');
  // 系统字段不是「该填的格子」：不进完整度。
  assert.equal(ext.fill, 'avoid');
  // 空白模板不补（它只是占位，不承载内容）。
  const blank = store.templates.find((t) => t.blank);
  assert.ok(!blank.fields.some((f) => f.key === 'ext'), '空白模板不该有 ext 字段');
});

test('entry update --layout：写进这一条自己的 ext 字段，同模板另一条不受影响', async () => {
  await makeTemplate('exttwo');
  await entries.addEntry({ template: 'exttwo', title: '第一条', set: { a: '1' } });
  await entries.addEntry({ template: 'exttwo', title: '第二条', set: { a: '2' } });

  await entries.updateEntry('第一条', { template: 'exttwo', layout: LAYOUT });

  const one = await entries.getEntry('第一条', { template: 'exttwo' });
  const two = await entries.getEntry('第二条', { template: 'exttwo' });
  assert.ok(one.ext, '第一条要有自己的 ext 文档');
  assert.equal(one.ext.layout.groups.g1.layouts.lg[0].i, 'b', '版式按给的存');
  assert.equal(two.ext, null, '另一条不该被牵连（改一条不动全部）');
  // 有效版式 = 本条目的 ext 版式（没有就用条目模板的默认编排）。
  assert.equal(one.layout.groups.g1.layouts.lg[0].i, 'b');
  assert.ok(two.layout, '另一条也有有效版式（来自条目模板的默认编排）');
  assert.equal(two.ext, null);
});

test('版式与顺序都落库：重新读库还在（不是内存里的临时状态）', async () => {
  await makeTemplate('extdb');
  await entries.addEntry({ template: 'extdb', title: '入库条目', set: { a: '1' } });
  await entries.updateEntry('入库条目', { template: 'extdb', layout: LAYOUT });

  // 重新从库里读（新的 loadStore = 新的 SELECT 组装）。
  const store = await loadStore();
  const entry = store.entries.find((e) => e.title === '入库条目');
  const doc = entry.values.ext;
  assert.ok(doc, 'ext 值要进 values（跟着条目走）');
  assert.equal(doc.layout.groups.g1.layouts.lg[0].i, 'b');
  // 顺序：版式说「块在哪」，顺序说「谁在前」——两者一起落盘。
  assert.deepEqual(doc.order.groups.g1, ['b', 'a'], '组内顺序按版式推');
  // 摊平后是**整条条目**的字段顺序（内置的原始资料袋也在里面——面板上它也占一块）。
  assert.deepEqual(doc.order.fields, ['b', 'a', 'source']);
  assert.equal(doc.v, E.EXT_DOC_VERSION);
});

test('--clear-layout：清掉这一条自己的版式，回到条目模板的默认编排', async () => {
  await makeTemplate('extclr');
  await entries.addEntry({ template: 'extclr', title: '可清条目', set: { a: '1' } });
  await entries.updateEntry('可清条目', { template: 'extclr', layout: LAYOUT });
  assert.ok((await entries.getEntry('可清条目', { template: 'extclr' })).ext);

  await entries.updateEntry('可清条目', { template: 'extclr', 'clear-layout': true });
  const got = await entries.getEntry('可清条目', { template: 'extclr' });
  assert.equal(got.ext, null, '清完就没有自己的版式了');
  assert.ok(got.layout, '但仍有有效版式（来自条目模板的默认编排）');
});

test('ext 是系统字段：不进完整度，也不欠用户一个「未填」', async () => {
  await makeTemplate('extfill');
  await entries.addEntry({ template: 'extfill', title: '完整度条目', set: { a: '1', b: '2' } });
  const got = await entries.getEntry('完整度条目', { template: 'extfill' });
  assert.ok(!got.missing.some((m) => m.key === 'ext'), 'ext 不该出现在未填清单里');
  // 也不能被算成「主动不填」（那个清单说的是用户自己的取舍，系统字段没有取舍）。
  assert.ok(!got.excluded.some((m) => m.key === 'ext'), 'ext 不该出现在不填清单里');
  assert.equal(got.completeness.total, 2, '完整度分母只算真的该填的字段');
  assert.equal(got.values.ext, null, '没自定义过版式时 ext 是空的');
});

test('坏版式当场报错，不许悄悄存进去', async () => {
  await makeTemplate('extbad');
  await entries.addEntry({ template: 'extbad', title: '坏版式条目', set: { a: '1' } });
  await assert.rejects(
    entries.updateEntry('坏版式条目', { template: 'extbad', layout: '这不是版式' }),
    /--layout 需要版式 JSON/,
  );
});

test('ext 字段的行为：脏 JSON 归一成空、坏形状报错、不引用附件、不进表格单元格', () => {
  const def = { key: 'ext', label: '条目扩展', type: 'ext' };
  const b = FIELD_BEHAVIOR.ext;
  assert.equal(b.coerce(def, null), null);
  assert.equal(b.coerce(def, ''), null);
  assert.equal(b.coerce(def, { v: 1, layout: { mode: 'grid', panels: [], groups: {} } }).v, E.EXT_DOC_VERSION);
  assert.throws(() => b.coerce(def, { v: 1, layout: '乱写' }), /扩展元数据格式不对/);
  assert.deepEqual(b.refs(def, { v: 1 }), []);
  assert.equal(b.cell, false);
  assert.equal(b.sensitive(def), false, '版式里没有秘密，不按密文处理');
});

test('sanitizeExtDoc / extOrderFromLayout：坏形状当没有，顺序按 y 再 x', () => {
  assert.equal(E.sanitizeExtDoc(null), null);
  assert.equal(E.sanitizeExtDoc('乱写'), null);
  assert.equal(E.sanitizeExtDoc({ v: 1 }), null, '没有版式也没有顺序 = 没有文档');
  const doc = E.sanitizeExtDoc({ v: 1, layout: { mode: 'grid', panels: ['g1'], groups: { g1: { layouts: { lg: [{ i: 'b', x: 0, y: 0, w: 6, h: 2 }] } } } } });
  assert.equal(doc.v, E.EXT_DOC_VERSION);

  const order = E.extOrderFromLayout(
    { mode: 'grid', panels: ['g1'], groups: { g1: { layouts: { lg: [{ i: 'b', x: 0, y: 0, w: 6, h: 2 }, { i: 'a', x: 6, y: 0, w: 6, h: 2 }] } } } },
    [{ id: 'g1', fields: [{ key: 'a' }, { key: 'b' }] }],
  );
  assert.deepEqual(order.groups.g1, ['b', 'a'], '同一行里按 x 排');
  assert.deepEqual(order.fields, ['b', 'a']);
  // 版式里没有的字段接在组尾（与 reconcileLayout 的「新字段接组尾」同一条口径）。
  const withNew = E.extOrderFromLayout(
    { mode: 'grid', panels: ['g1'], groups: { g1: { layouts: { lg: [{ i: 'a', x: 0, y: 0, w: 6, h: 2 }] } } } },
    [{ id: 'g1', fields: [{ key: 'a' }, { key: 'c' }] }],
  );
  assert.deepEqual(withNew.groups.g1, ['a', 'c']);
  assert.equal(L.LAYOUT_VERSION, 1, '版式版本没动');
});

test('#68 orderFieldsByGroup：组内顺序表 → 字段排序（块布局与表单视图同一份口径）', () => {
  const fields = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  // 顺序表生效：b → d →（a、c 不在表里，保持原相对序接在末尾）
  assert.deepEqual(E.orderFieldsByGroup(fields, ['d', 'b']).map((f) => f.key), ['d', 'b', 'a', 'c']);
  // 没有顺序表 / 空表 → 原样（不许打乱模板顺序）
  assert.deepEqual(E.orderFieldsByGroup(fields, null).map((f) => f.key), ['a', 'b', 'c', 'd']);
  assert.deepEqual(E.orderFieldsByGroup(fields, []).map((f) => f.key), ['a', 'b', 'c', 'd']);
  // 脏表（引用不存在的字段）不炸、不吞字段
  assert.deepEqual(E.orderFieldsByGroup(fields, ['zz', 'c']).map((f) => f.key), ['c', 'a', 'b', 'd']);
  // 输入不被改写
  assert.deepEqual(fields.map((f) => f.key), ['a', 'b', 'c', 'd']);
});
