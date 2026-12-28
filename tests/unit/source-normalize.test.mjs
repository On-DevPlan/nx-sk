// source（原始资料袋）的纯函数回归：v15 删模板后仍要保证归一/摘要/内嵌图识别。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { normalizeSourceItems, sourceImageIds, sourceItemSummary } = await import('../../src/core/fields/source/normalize.ts');

test('归一：只有 task / file 两种，空壳丢掉，id/时间自动补；老的 text / url 归成任务草稿', () => {
  const fromArray = normalizeSourceItems([{ kind: 'task', text: '第一段' }, { kind: 'task', text: '   ' }]);
  assert.equal(fromArray.length, 1, '空 item 丢掉');
  assert.equal(fromArray[0].kind, 'task');
  assert.ok(fromArray[0].id, 'id 自动生成');
  assert.ok(fromArray[0].addedAt, '时间自动补');
  assert.equal(fromArray[0].name, '第一段', '名字缺省按内容推断');

  // 老数据只读兼容：url → task（正文保真、进草稿态）；text → task；file 保持附件。
  const fromJson = normalizeSourceItems('[{"kind":"url","url":"https://a.example"}]');
  assert.equal(fromJson[0].kind, 'task');
  assert.equal(fromJson[0].text, 'https://a.example');
  assert.equal(fromJson[0].status, 'draft');

  const fromText = normalizeSourceItems('随手记一句');
  assert.equal(fromText.length, 1);
  assert.equal(fromText[0].kind, 'task');
  assert.equal(fromText[0].text, '随手记一句');
  assert.equal(fromText[0].status, 'draft');

  const withFile = normalizeSourceItems([{ kind: 'file', fileId: 'f_a', name: 'a.pdf', ackAt: '2026-12-28T00:00:00.000Z', status: 'pending' }]);
  assert.equal(withFile[0].kind, 'file');
  assert.equal(withFile[0].ackAt, '2026-12-28T00:00:00.000Z');
  assert.equal(withFile[0].status, 'pending');

  assert.equal(normalizeSourceItems(null), null);
  assert.equal(normalizeSourceItems('  '), null);
  assert.equal(sourceItemSummary(fromText[0]), '随手记一句');
});

test('text 里的图片语法不进标题：第一行是一张图时，标题不能是一串 id', () => {
  const [item] = normalizeSourceItems([{ kind: 'task', text: '![聊天截图](f_abc123)\n后面的说明文字' }]);
  assert.notEqual(item.name, '一段文字');
  assert.ok(!item.name.includes('f_abc123'), 'id 不能出现在标题里');
  assert.ok(item.name.includes('后面的说明文字'), '取的是第一行剩下的文字');
});

test('摘要把图片语法压成 [图: 说明]', () => {
  const [item] = normalizeSourceItems([{ kind: 'task', text: '看这张\n![发票](f_img1) 和 ![外链](https://x/y.png)' }]);
  const sum = sourceItemSummary(item);
  assert.ok(!sum.includes('](f_'), '摘要里不该有 md 引用');
  assert.ok(sum.includes('[图: 发票]') && sum.includes('[图: 外链]'));
});

test('sourceImageIds：只收正文内嵌的附件图（去重、跳过外链与 file item）', () => {
  const items = normalizeSourceItems([
    { kind: 'task', text: '![a](f_one) 和 ![b](https://x/y.png) 与重复 ![a2](f_one)' },
    { kind: 'file', fileId: 'f_file_item' },
    { kind: 'task', text: '没有图' },
  ]);
  assert.deepEqual(sourceImageIds(items), ['f_one']);
});