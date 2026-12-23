// mindmap 模块的 CLI 往返：import(get) → set → export → --dry-run → 错误口径。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-mindmap-cli-');

const { addEntry } = await import('../../src/modules/entries/service.ts');
const { addEntryField } = await import('../../src/modules/entries/fields.ts');
const { getMap, setMap, importMarkdown, exportMarkdown } = await import('../../src/modules/mindmap/service.ts');

test('mindmap CLI 往返：导入 → 读 → 整份写回 → 导出 Markdown', async () => {
  const entry = await addEntry({ title: '导图用例' });
  await addEntryField(entry.id, { name: '学习路线', type: 'mindmap' });

  const dry = await importMarkdown({
    entry: entry.id, field: '学习路线',
    markdown: '# AI\n- RAG\n', 'dry-run': true,
  });
  assert.equal(dry.status, 'skipped');
  assert.equal(dry.wouldImport.nodeCount, 2);

  const imported = await importMarkdown({ entry: entry.id, field: '学习路线', markdown: '# AI\n## 基础\n- Python\n- 数学\n' });
  assert.equal(imported.status, 'ok');
  assert.equal(imported.nodeCount, 4);
  assert.equal(imported.depth, 3);

  const got = await getMap({ entry: entry.id, field: '学习路线' });
  assert.equal(got.title, 'AI');
  assert.equal(got.doc.nodeData.children[0].topic, '基础');

  const set = await setMap({
    entry: entry.id, field: '学习路线',
    data: { title: '新图', nodeData: { id: 'root', topic: '中心', children: [{ id: 'c1', topic: '一' }, { id: 'c2', topic: '二' }] } },
  });
  assert.equal(set.status, 'ok');
  assert.equal(set.nodeCount, 3);
  const exp = await exportMarkdown({ entry: entry.id, field: '学习路线' });
  assert.equal(exp.markdown, '# 中心\n- 一\n- 二\n');

  const drySet = await setMap({ entry: entry.id, field: '学习路线', data: { nodeData: { topic: '不落盘' } }, 'dry-run': true });
  assert.equal(drySet.status, 'skipped');
  assert.equal((await getMap({ entry: entry.id, field: '学习路线' })).doc.nodeData.topic, '中心');
});

test('mindmap 错误口径：缺字段 / 非 mindmap 字段 / 空大纲 / 坏 JSON', async () => {
  const entry = await addEntry({ title: '错误用例' });
  await addEntryField(entry.id, { name: '备注', type: 'text' });
  await addEntryField(entry.id, { name: '导图', type: 'mindmap' });
  await assert.rejects(() => getMap({ entry: entry.id, field: '不存在' }), /没有字段/);
  await assert.rejects(() => getMap({ entry: entry.id, field: '备注' }), /不是 mindmap/);
  await assert.rejects(() => importMarkdown({ entry: entry.id, field: '导图', markdown: '   ' }), /缺少 --markdown/);
  await assert.rejects(() => setMap({ entry: entry.id, field: '导图', data: '{bad json' }), /不是合法 JSON/);
});
