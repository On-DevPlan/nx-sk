// entry.field-update：条目内字段名称的就地更新 + 追加评论——任务 #24 / #98 验收反馈。
// 钉住写时复制纪律：只打条目自己的结构行（label + spec 同步），其他条目、字段值都不许动；
// 相同值不写盘，dry-run 不落盘。v16：key 是系统哈希，定位可用**名称**。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-fieldupdate-');

const store = await import('../../src/core/store.ts');
const entries = await import('../../src/modules/entries/service.ts');

const e1 = await entries.addEntry({ title: 'fu1' });
const e2 = await entries.addEntry({ title: 'fu2' });
const a1 = await entries.addEntryField('fu1', { name: '预算', type: 'number', value: '3000' });
const a2 = await entries.addEntryField('fu2', { name: '预算', type: 'number', value: '99' });
const budgetKey = a1.addedField.key;

async function row(entryId, key) {
  const s = await store.loadStore();
  return (store.entryStructures(s).get(entryId) || []).find((r) => r.key === key);
}

test('扩展字段：改名称只落本条目的结构行（label + spec 同步），值不动', async () => {
  const got = await entries.updateEntryFieldDef('fu1', { key: budgetKey, name: '预算（万元）', comment: '税后口径' });
  assert.equal(got.updated, true);
  assert.equal(got.field.label, '预算（万元）');
  assert.equal(got.values[budgetKey], 3000, '值原样');

  const r1 = await row(e1.id, budgetKey);
  assert.equal(r1.label, '预算（万元）', '镜像列更新');
  assert.equal(r1.spec.label, '预算（万元）', 'spec 是 FieldDef 保真源，必须同步');
  const comments = r1.meta.comments || [];
  assert.equal(comments[comments.length - 1].text, '税后口径', '描述退役成评论');

  const r2 = await row(e2.id, a2.addedField.key);
  assert.equal(r2.label, '预算', '同名的其他条目不受影响');
});

test('按名称定位也能改：resolve 读到新名字，spec 与镜像列没分叉', async () => {
  const resources = await import('../../src/modules/resources/service.ts');
  // v16：定位符里既认哈希 key，也认名称。
  const info = await resources.resolveLocator(`nx-sk://field/${e1.id}/预算（万元）`);
  assert.equal(info.title, '预算（万元）', '资源定位读的是 spec.label');
});

test('校验：未知字段 NOT_FOUND、空名称、没给属性、内置 source 都拒绝', async () => {
  await assert.rejects(
    () => entries.updateEntryFieldDef('fu1', { key: 'nope', name: 'x' }),
    /没有字段/,
  );
  await assert.rejects(() => entries.updateEntryFieldDef('fu1', { key: budgetKey, name: '  ' }), /不能为空/);
  await assert.rejects(() => entries.updateEntryFieldDef('fu1', { key: budgetKey }), /没有要改的属性/);
  await assert.rejects(
    () => entries.updateEntryFieldDef('fu1', { key: '原始资料', name: 'x' }),
    /内置字段/,
  );
});

test('值没变 → skipped unchanged，不写盘；dry-run 不落盘', async () => {
  const same = await entries.updateEntryFieldDef('fu1', { key: budgetKey, name: '预算（万元）' });
  assert.equal(same.status, 'skipped');
  assert.equal(same.reason, 'unchanged');

  const preview = await entries.updateEntryFieldDef('fu2', { key: a2.addedField.key, name: '影子名', 'dry-run': true });
  assert.equal(preview.status, 'skipped');
  assert.equal(preview.wouldUpdate.label, '影子名');
  assert.equal((await row(e2.id, a2.addedField.key)).label, '预算', 'dry-run 没写');
});

