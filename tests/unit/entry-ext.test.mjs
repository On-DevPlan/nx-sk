// 条目版式与排序（entries.ext 列，schema v11）：**这一条**自己的显示关系。
//
// 钉的是语义（任务 #68 的口径）：
//   - 布局是 entries 表的一列（ext），不是字段——字段下拉里没有它、模板结构里也没有；
//   - `entry update --layout` 写的是**这一条**的版式：同模板的另一条不受影响；
//   - 版式与顺序都进 DB（直接查 entries.ext 列还在）——不是内存里的临时状态；
//   - `--clear-layout` 清回条目模板的默认编排；
//   - 布局不参与完整度（它不是一格可填的内容）；
//   - 坏形状（手搓的脏 JSON）当场报错，不许悄悄存进去。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const E = await import('../../src/shared/entryExt.ts');
const L = await import('../../src/shared/blockLayout.ts');
const templates = await import('../../src/modules/templates/service.ts');
const entries = await import('../../src/modules/entries/service.ts');
const { loadStore } = await import('../../src/core/store.ts');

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

test('布局不是字段：模板结构里没有 ext / extGroup，字段清单也不会有 ext', async () => {
  await makeTemplate('exttpl');
  const store = await loadStore();
  const sec = store.templates.find((t) => t.id === 'exttpl');
  const keys = sec.fields.map((f) => f.key);
  assert.ok(!keys.includes('ext'), `模板不该再有 ext 字段：${keys.join(',')}`);
  assert.ok(!sec.fields.some((f) => f.type === 'ext'), '字段类型里也不该有 ext');
  // getEntry 下发的字段清单（entryFields）里也没有 ext——它不是字段
  const created = await entries.addEntry({ template: 'exttpl', title: '清单条目' });
  const got = await entries.getEntry(created.id, { template: 'exttpl' });
  assert.ok(!got.entryFields.some((f) => String(f.key) === 'ext'), 'entryFields 里没有 ext');
});

test('entry update --layout：写进这一条自己的 entries.ext 列，同模板另一条不受影响', async () => {
  await makeTemplate('exttwo');
  await entries.addEntry({ template: 'exttwo', title: '第一条', set: { a: '1' } });
  await entries.addEntry({ template: 'exttwo', title: '第二条', set: { a: '2' } });

  await entries.updateEntry('第一条', { template: 'exttwo', layout: LAYOUT });

  const one = await entries.getEntry('第一条', { template: 'exttwo' });
  const two = await entries.getEntry('第二条', { template: 'exttwo' });
  assert.ok(one.ext, '第一条要有自己的 ext 文档');
  assert.equal(one.ext.layout.groups.g1.layouts.lg[0].i, 'b', '版式按给的存');
  assert.equal(two.ext, null, '另一条不该被牵连（改一条不动全部）');
  assert.equal(one.layout.groups.g1.layouts.lg[0].i, 'b');
  assert.ok(two.layout, '另一条也有有效版式（来自条目模板的默认编排）');
});

test('版式与顺序都落库：直接查 entries.ext 列还在（不是内存状态、也不是字段值）', async () => {
  await makeTemplate('extdb');
  const created = await entries.addEntry({ template: 'extdb', title: '入库条目', set: { a: '1' } });
  await entries.updateEntry('入库条目', { template: 'extdb', layout: LAYOUT });

  // 1) 直接查库：entries.ext 列就是那份 JSON（不是 entry_fields/field_data）
  const { DatabaseSync } = await import('node:sqlite');
  const { dbFile } = await import('../../src/core/paths.ts');
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  const row = db.prepare('SELECT ext FROM entries WHERE id = ?').get(created.id);
  assert.ok(row && row.ext, 'entries.ext 列应有值');
  const colDoc = JSON.parse(String(row.ext));
  assert.equal(colDoc.layout.groups.g1.layouts.lg[0].i, 'b');
  const fieldRow = db.prepare("SELECT count(*) AS c FROM entry_fields WHERE entry_id = ? AND key = 'ext'").get(created.id);
  assert.equal(Number(fieldRow.c), 0, '不该再有 ext 字段行');

  // 2) 重新 loadStore（新的 SELECT 组装）也读得到，且顺序按版式推
  const store = await loadStore();
  const entry = store.entries.find((e) => e.title === '入库条目');
  assert.ok(entry.ext, 'ext 跟着条目走（entries 列）');
  assert.deepEqual(entry.ext.order.groups.g1, ['b', 'a'], '组内顺序按版式推');
  assert.equal(entry.ext.v, E.EXT_DOC_VERSION);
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

test('布局不参与完整度：未填清单里没有它，分母只算真的该填的字段', async () => {
  await makeTemplate('extfill');
  await entries.addEntry({ template: 'extfill', title: '完整度条目', set: { a: '1', b: '2' } });
  const got = await entries.getEntry('完整度条目', { template: 'extfill' });
  assert.ok(!got.missing.some((m) => m.key === 'ext'));
  assert.ok(!got.excluded.some((m) => m.key === 'ext'));
  assert.equal(got.completeness.total, 2, '完整度分母只算真的该填的字段');
  assert.equal(got.values.ext, undefined, 'values 里没有 ext（它不是字段值）');
});

test('坏版式当场报错，不许悄悄存进去', async () => {
  await makeTemplate('extbad');
  await entries.addEntry({ template: 'extbad', title: '坏版式条目', set: { a: '1' } });
  await assert.rejects(
    entries.updateEntry('坏版式条目', { template: 'extbad', layout: '这不是版式' }),
    /--layout 需要版式 JSON/,
  );
});

test('orderFieldsByGroup：组内顺序表 → 字段排序（块布局与表单视图同一份口径）', () => {
  const fields = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  assert.deepEqual(E.orderFieldsByGroup(fields, ['d', 'b']).map((f) => f.key), ['d', 'b', 'a', 'c']);
  assert.deepEqual(E.orderFieldsByGroup(fields, null).map((f) => f.key), ['a', 'b', 'c', 'd']);
  assert.deepEqual(E.orderFieldsByGroup(fields, []).map((f) => f.key), ['a', 'b', 'c', 'd']);
  assert.deepEqual(E.orderFieldsByGroup(fields, ['zz', 'c']).map((f) => f.key), ['c', 'a', 'b', 'd']);
  assert.deepEqual(fields.map((f) => f.key), ['a', 'b', 'c', 'd']);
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
  assert.equal(L.LAYOUT_VERSION, 1, '版式版本没动');
});
