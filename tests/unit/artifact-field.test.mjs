// artifact（AI 回答字段化）契约：解析、coerce、格式，以及 demo 的每种 block 都有 renderer。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { parseArtifact, artifactSummary, formatArtifact } = await import('../../src/shared/fields/artifact/index.ts');
const { behavior } = await import('../../src/core/fields/artifact/index.ts');

const demoSource = readFileSync(new URL('../../src/web/frontend/components/fields/artifact/demo.ts', import.meta.url), 'utf8');
const rendererSource = readFileSync(new URL('../../src/web/frontend/components/fields/artifact/renderers.tsx', import.meta.url), 'utf8');

test('parseArtifact：脏输入不抛、字段 id 补齐、tags 去空', () => {
  assert.deepEqual(parseArtifact(null), { v: 1, fields: [] });
  assert.deepEqual(parseArtifact('not json'), { v: 1, fields: [] });
  const doc = parseArtifact({
    title: '测试', summary: '摘要', tags: ['a', '', 'a'],
    fields: [{ type: 'heading', text: 'hi' }, null, { type: '', id: 'bad' }, { type: 'text', id: 't1' }],
  });
  assert.equal(doc.title, '测试');
  assert.deepEqual(doc.tags, ['a', 'a']);
  assert.equal(doc.fields.length, 2);
  assert.equal(doc.fields[0].id, 'f1');
  assert.equal(artifactSummary(doc), '测试 · 2 字段');
  assert.ok(formatArtifact(doc).includes('测试 · 2 字段'));
});

test('behavior.coerce：空值归一为 null，有内容按 doc 落盘；format 输出摘要', () => {
  assert.equal(behavior.coerce({ label: 'x', type: 'artifact' }, ''), null);
  assert.equal(behavior.coerce({ label: 'x', type: 'artifact' }, { fields: [] }), null);
  const doc = behavior.coerce({ label: 'x', type: 'artifact' }, { title: 'T', fields: [{ type: 'text', id: 'a', text: 'hi' }] });
  assert.equal(doc.title, 'T');
  assert.equal(doc.fields[0].type, 'text');
  assert.deepEqual(behavior.format({}, doc, {}), ['T · 1 字段']);
});

test('demo 的每种 block type 都在 renderer 注册表里', () => {
  const demoTicks = [...demoSource.matchAll(/type:\s*'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]);
  const types = [...new Set(demoTicks)];
  for (const t of types) {
    assert.match(rendererSource, new RegExp(`\\b${t}:\\s*\\w+Block,`), `demo 的 ${t} 没有 renderer`);
  }
  assert.equal(types.length, 30, `demo 应覆盖 30 种 block，实际 ${types.length}`);
});
