// 模板默认 tag → 条目继承、tag 检索、快速搜索 API（任务 #51）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-tags-');

const entries = await import('../../src/modules/entries/service.ts');
const { searchEntries, entryMatchesTags } = await import('../../src/modules/entries/search.ts');

test('tag 直接写在条目上；list / search 按 tag 过滤', async () => {
  const a = await entries.addEntry({ title: '甲', tags: ['alpha'], data: { name: '甲' } });
  const b = await entries.addEntry({ title: '乙', tags: ['beta'], data: { name: '乙' } });
  assert.deepEqual((await entries.getEntry(a.id)).tags, ['alpha']);
  assert.deepEqual((await entries.getEntry(b.id)).tags, ['beta']);
  const list = await entries.listEntries({ tag: 'alpha' });
  assert.deepEqual(list.entries.map((e) => e.title), ['甲']);
  const none = await entries.listEntries({ tag: 'alpha,beta', 'tag-mode': 'all' });
  assert.equal(none.count, 0);
});

test('entry list / search 按 tag 精确过滤；多 tag 默认任一，tag-mode=all 全中', async () => {
  assert.equal(entryMatchesTags({ tags: ['a', 'b'] }, 'a,b', 'any'), true);
  assert.equal(entryMatchesTags({ tags: ['a'] }, 'a,b', 'all'), false);
  assert.equal(entryMatchesTags({ tags: ['a', 'b'] }, 'a,b', 'all'), true);

  const list = await entries.listEntries({ tag: 'alpha' });
  assert.deepEqual(list.entries.map((e) => e.title), ['甲']);
  const none = await entries.listEntries({ tag: 'alpha,beta', 'tag-mode': 'all' });
  assert.equal(none.count, 0);
});

test('快速搜索：标题 / tag / 字段值都能命中，且不返回完整 values', async () => {
  const hitTitle = await searchEntries({ q: '甲' });
  assert.equal(hitTitle.hits[0].id.startsWith('e_'), true);
  assert.equal(hitTitle.hits[0].values, undefined);
  assert.equal(hitTitle.hits[0].fields.includes('name'), true);

  const hitTag = await searchEntries({ tag: 'alpha' });
  assert.equal(hitTag.total, 1);
  assert.equal(hitTag.hits[0].title, '甲');

  await entries.addEntry({ title: '丙', data: { name: '丙', memo: '另一个值' } });
  const after = await searchEntries({ q: '另一个值' });
  assert.equal(after.hits.some((h) => h.title === '丙'), true);
});

test('条目 tags 被整体替换：trim、去空、去重；list --tag 按新 tags 筛', async () => {
  const a = (await entries.listEntries({ tag: 'alpha' })).entries.find((e) => e.title === '甲');
  assert.ok(a, '找不到用于替换 tags 的条目');
  await entries.updateEntry(a.id, { tags: ['  只留自定义 ', '只留自定义', ''] });
  assert.deepEqual((await entries.getEntry(a.id)).tags, ['只留自定义'], '替换时 trim、去空、去重');
  assert.equal((await entries.listEntries({ tag: 'alpha' })).count, 0, '旧 tag 不再命中');
  assert.equal((await entries.listEntries({ tag: '只留自定义' })).entries.some((e) => e.id === a.id), true);
});
