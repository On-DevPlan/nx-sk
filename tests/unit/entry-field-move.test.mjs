// #69：字段移入/移出分组 —— 改的是**这一条自己的组字段 keys**（写时复制），
// 允许「未归组」；布局与顺序（entries.ext 列）随之对齐；同模板的其他条目不受影响。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome();

const templates = await import('../../src/modules/templates/service.ts');
const entries = await import('../../src/modules/entries/service.ts');

/** 两个组 × 各两个字段的小模板。 */
async function makeTemplate(id) {
  await templates.addTemplate({
    id,
    title: id,
    groups: [{ id: 'g1', title: '一组' }, { id: 'g2', title: '二组' }],
    fields: [
      { key: 'a', label: '甲', type: 'text', group: 'g1' },
      { key: 'b', label: '乙', type: 'text', group: 'g1' },
      { key: 'c', label: '丙', type: 'text', group: 'g2' },
      { key: 'd', label: '丁', type: 'text', group: 'g2' },
    ],
  });
}

const groupOf = (got, key) => got.entryFields.find((f) => f.key === key).group;

test('移组：a 从一组挪到二组（组字段 keys 改的是这一条自己的值）', async () => {
  await makeTemplate('mv1');
  const created = await entries.addEntry({ template: 'mv1', title: '甲条' });
  const other = await entries.addEntry({ template: 'mv1', title: '乙条' });
  const got = await entries.moveEntryField(created.id, { key: 'a', to: 'g2' });
  assert.equal(got.moved, true);
  assert.equal(got.from, 'g1');
  assert.equal(got.to, 'g2');
  assert.equal(groupOf(got, 'a'), 'g2');
  // 另一条不受影响（写时复制）
  const o = await entries.getEntry(other.id, { template: 'mv1' });
  assert.equal(groupOf(o, 'a'), 'g1');
  // 条目模板字典也不动
  const sec = await templates.getTemplate('mv1');
  const g1 = sec.fieldList.find((f) => f.key === 'g1');
  assert.ok(g1.keys.includes('a'), '模板字典的 g1 不该被条目级移动改掉');
});

test('移出：b --to "" → 未归组（groups 里多一块「未归组」面板，entries.ext 顺序表也有）', async () => {
  await makeTemplate('mv2');
  await entries.addEntry({ template: 'mv2', title: '移出条目' });
  const list = await entries.listEntries({ template: 'mv2' });
  const id = list.entries.find((e) => e.title === '移出条目').id;
  const got = await entries.moveEntryField(id, { key: 'b', to: '' });
  assert.equal(got.moved, true);
  assert.equal(got.to, '');
  assert.equal(groupOf(got, 'b'), '__ungrouped__', '未归组字段归到伪面板');
  const g = got.groups.find((x) => x.id === '__ungrouped__');
  assert.ok(g, 'groups 里应有「未归组」面板');
  const order = got.ext?.order?.groups || {};
  assert.ok(order.__ungrouped__?.includes('b'), 'entries.ext 顺序表应把 b 记进未归组');
  // 再移回一组：伪面板消失
  const back = await entries.moveEntryField(id, { key: 'b', to: 'g1' });
  assert.equal(back.groups.some((x) => x.id === '__ungrouped__'), false, '没有未归组字段时不该有伪面板');
  assert.equal(groupOf(back, 'b'), 'g1');
});

test('幂等 / 校验：同组移动 skipped；未知目标组与组容器都拒绝', async () => {
  const list = await entries.listEntries({ template: 'mv2' });
  const id = list.entries.find((e) => e.title === '移出条目').id;
  const same = await entries.moveEntryField(id, { key: 'b', to: 'g1' });
  assert.equal(same.status, 'skipped');
  assert.equal(same.reason, 'unchanged');
  await assert.rejects(() => entries.moveEntryField(id, { key: 'c', to: 'nope' }), /没有分组/);
  await assert.rejects(() => entries.moveEntryField(id, { key: 'g2', to: 'g1' }), /分组容器/);
  await assert.rejects(() => entries.moveEntryField(id, { key: 'zzz', to: 'g1' }), /没有字段/);
});

test('--before：插到目标组指定成员之前（entries.ext 的顺序表按新 keys 推）', async () => {
  await makeTemplate('mv3');
  await entries.addEntry({ template: 'mv3', title: '插位条目' });
  const list = await entries.listEntries({ template: 'mv3' });
  const id = list.entries.find((e) => e.title === '插位条目').id;
  const got = await entries.moveEntryField(id, { key: 'a', to: 'g2', before: 'c' });
  assert.equal(got.moved, true);
  // keys 落库：重新读出，g2 的 keys 里 a 在 c 之前
  const again = await entries.getEntry(id, { template: 'mv3' });
  const g2Order = again.ext?.order?.groups?.g2 || [];
  assert.ok(g2Order.includes('a') && g2Order.includes('c'), JSON.stringify(g2Order));
  assert.ok(g2Order.indexOf('a') < g2Order.indexOf('c'), '顺序表里 a 应在 c 之前');
});

test('布局确实落 entries.ext 列（不是 ext 字段、不是 field_data）', async () => {
  const list = await entries.listEntries({ template: 'mv3' });
  const id = list.entries.find((e) => e.title === '插位条目').id;
  const got = await entries.getEntry(id, { template: 'mv3' });
  assert.ok(got.ext?.layout, 'ext 里有 layout（条目自己的版式）');
  const { DatabaseSync } = await import('node:sqlite');
  const { dbFile } = await import('../../src/core/paths.ts');
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  const row = db.prepare('SELECT ext FROM entries WHERE id = ?').get(id);
  assert.ok(row && row.ext, 'entries.ext 列应有值');
  const doc = JSON.parse(String(row.ext));
  assert.ok(doc.order?.groups, 'DB 里的 ext 带按组映射的顺序表');
  const extFieldRow = db.prepare("SELECT count(*) AS c FROM entry_fields WHERE entry_id = ? AND key = 'ext'").get(id);
  assert.equal(Number(extFieldRow.c), 0, '不该再有 ext 字段行');
});
