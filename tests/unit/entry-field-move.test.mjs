// 块移动（#76 / v12）：归属不再改「组字段的 keys」，而是写**这一条自己结构行**的
// parent / sort（结构树）。布局坐标（entries.ext.layout/order）不再是结构的一部分。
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
const kidsOf = (got, parent) => got.structure.filter((x) => x.parent === parent).map((x) => x.key);

test('移组：a 从一组挪到二组（写的是这一条自己的结构行）', async () => {
  await makeTemplate('mv1');
  const created = await entries.addEntry({ template: 'mv1', title: '甲条' });
  const other = await entries.addEntry({ template: 'mv1', title: '乙条' });
  const got = await entries.moveEntryBlock(created.id, { key: 'a', to: 'g2' });
  assert.equal(got.moved, true);
  assert.equal(got.from, 'g1');
  assert.equal(got.to, 'g2');
  assert.equal(groupOf(got, 'a'), 'g2');
  // 另一条不受影响（写时复制）
  const o = await entries.getEntry(other.id, { template: 'mv1' });
  assert.equal(groupOf(o, 'a'), 'g1');
  // 条目模板字典也不动
  const sec = await templates.getTemplate('mv1');
  assert.equal(sec.fieldList.find((f) => f.key === 'a').parent, 'g1', '模板字典的归属不该被条目级移动改掉');
});

test('移出：b --to "" → 回到正文（parent=null），没有「未归组」伪面板', async () => {
  await makeTemplate('mv2');
  await entries.addEntry({ template: 'mv2', title: '移出条目' });
  const list = await entries.listEntries({ template: 'mv2' });
  const id = list.entries.find((e) => e.title === '移出条目').id;
  const got = await entries.moveEntryBlock(id, { key: 'b', to: '' });
  assert.equal(got.moved, true);
  assert.equal(groupOf(got, 'b'), undefined, '移出后不归任何组（面板把它当正文）');
  assert.equal(got.groups.some((x) => x.id === '__ungrouped__'), false, '没有「未归组」伪面板这个东西');
  assert.equal(got.structure.find((x) => x.key === 'b').parent, null);
  // 再移回一组
  const back = await entries.moveEntryBlock(id, { key: 'b', to: 'g1' });
  assert.equal(groupOf(back, 'b'), 'g1');
});

test('幂等 / 校验：同组移动 skipped；未知容器与未知块都拒绝', async () => {
  const list = await entries.listEntries({ template: 'mv2' });
  const id = list.entries.find((e) => e.title === '移出条目').id;
  const same = await entries.moveEntryBlock(id, { key: 'b', to: 'g1' });
  assert.equal(same.status, 'skipped');
  assert.equal(same.reason, 'unchanged');
  await assert.rejects(() => entries.moveEntryBlock(id, { key: 'c', to: 'nope' }), /没有容器/);
  await assert.rejects(() => entries.moveEntryBlock(id, { key: 'zzz', to: 'g1' }), /没有块/);
});

test('#74/#75 容器本身也能拖：嵌套进另一容器 / 回到正文 / 成环被拒', async () => {
  await makeTemplate('mv4');
  await entries.addEntry({ template: 'mv4', title: '嵌套条目' });
  const list = await entries.listEntries({ template: 'mv4' });
  const id = list.entries.find((e) => e.title === '嵌套条目').id;
  const parentOf = (got, gid) => (got.groups.find((g) => g.id === gid) || {}).parent ?? null;

  // 嵌套：二组拖进一组
  const nested = await entries.moveEntryBlock(id, { key: 'g2', to: 'g1' });
  assert.equal(nested.moved, true);
  assert.equal(parentOf(nested, 'g2'), 'g1', '二组成了一组的子容器');
  assert.deepEqual(kidsOf(nested, 'g2').sort(), ['c', 'd'], 'c/d 仍在二组里');
  assert.equal(parentOf(nested, 'g1'), null, '一组还在正文');

  // 成环：一组拖进自己的子容器 → 拒绝，且不落盘
  await assert.rejects(() => entries.moveEntryBlock(id, { key: 'g1', to: 'g2' }), /不能把/);
  const again = await entries.getEntry(id, { template: 'mv4' });
  assert.equal(parentOf(again, 'g1'), null, '被拒的移动不该改结构');

  // 回到正文：二组从一组里拖出来
  const top = await entries.moveEntryBlock(id, { key: 'g2', to: '' });
  assert.equal(parentOf(top, 'g2'), null);
});

test('同容器换位：--to 同一个容器 + --before → 兄弟顺序变', async () => {
  await makeTemplate('mv5');
  await entries.addEntry({ template: 'mv5', title: '换位条目' });
  const list = await entries.listEntries({ template: 'mv5' });
  const id = list.entries.find((e) => e.title === '换位条目').id;
  const got = await entries.moveEntryBlock(id, { key: 'b', to: 'g1', before: 'a' });
  assert.equal(got.moved, true);
  assert.deepEqual(kidsOf(got, 'g1'), ['b', 'a'], '结构树里 b 应在 a 之前');
  // 原地不动：已经在最前，再要「插到 a 之前」= 没变化
  const again = await entries.moveEntryBlock(id, { key: 'b', to: 'g1', before: 'a' });
  assert.equal(again.status, 'skipped');
});

test('--before：插到目标容器指定成员之前（落的是 sort，不是 keys）', async () => {
  await makeTemplate('mv3');
  await entries.addEntry({ template: 'mv3', title: '插位条目' });
  const list = await entries.listEntries({ template: 'mv3' });
  const id = list.entries.find((e) => e.title === '插位条目').id;
  const got = await entries.moveEntryBlock(id, { key: 'a', to: 'g2', before: 'c' });
  assert.equal(got.moved, true);
  const again = await entries.getEntry(id, { template: 'mv3' });
  const order = kidsOf(again, 'g2');
  assert.ok(order.includes('a') && order.includes('c'), JSON.stringify(order));
  assert.ok(order.indexOf('a') < order.indexOf('c'), '结构里 a 应在 c 之前');
});

test('结构确实落 entry_fields 的 kind/parent/sort 列（不再是 ext 里的顺序表）', async () => {
  const list = await entries.listEntries({ template: 'mv3' });
  const id = list.entries.find((e) => e.title === '插位条目').id;
  const { DatabaseSync } = await import('node:sqlite');
  const { dbFile } = await import('../../src/core/paths.ts');
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  const row = db.prepare("SELECT kind, parent, sort FROM entry_fields WHERE entry_id = ? AND key = 'a'").get(id);
  assert.equal(row.kind, 'field');
  assert.equal(row.parent, 'g2');
  assert.ok(Number.isInteger(Number(row.sort)));
  const ext = db.prepare('SELECT ext FROM entries WHERE id = ?').get(id);
  assert.equal(JSON.parse(String(ext.ext || 'null')), null, '移动不写 entries.ext（结构树是唯一真相）');
  db.close();
});
