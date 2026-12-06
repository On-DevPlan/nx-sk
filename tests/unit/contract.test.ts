// 契约测试：钉住**面板与 agent 真正依赖的响应形状**。
//
// 只断言键与关键语义，不做逐字节快照。改字段名/删字段会红，多一个字段不会红。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTempHome } from '../helpers.mjs';

// 必须先指到临时 home，再加载任何读 paths 的模块（模块顶层会解析 ENV）。
await useTempHome('nx-sk-contract-');

const { FIELD_TYPES } = await import('../../src/core/fields.ts');
const { bootstrapInfo } = await import('../../src/modules/system/service.ts');
const { listEntries, getEntry, addEntry } = await import('../../src/modules/entries/service.ts');
const { listFiles } = await import('../../src/modules/files/service.ts');

const keysOf = (o: object) => Object.keys(o).sort();

const created = await addEntry({
  title: '契约条目',
  desc: '契约测试用',
  set: { 名称: '示例', 数量: 3, 完成: true, 清单: [{ name: 'a', value: 'b' }] },
});

test('bootstrap：顶层键与字段类型下发', async () => {
  const info = await bootstrapInfo();
  assert.deepEqual(keysOf(info), [
    'app', 'builtin', 'commands', 'corrupt', 'counts', 'envOverrides', 'fieldTypeLabels',
    'fieldTypes', 'home', 'migration', 'settings', 'storePath', 'storePathRaw', 'tree', 'vault',
  ]);
  // 「后端加了一种字段类型、面板下拉框看不到」由这条挡住：下发的就是唯一清单本身。
  assert.deepEqual([...info.fieldTypes], [...FIELD_TYPES]);
  for (const t of FIELD_TYPES) assert.equal(typeof info.fieldTypeLabels[t], 'string');
  assert.deepEqual(keysOf(info.counts), ['commands', 'entries']);
  assert.deepEqual(keysOf(info.app), ['label', 'name', 'node', 'platform', 'version']);
});

test('entry list：count / total / entries', async () => {
  const d = await listEntries({});
  assert.deepEqual(keysOf(d), ['count', 'entries', 'total']);
  assert.equal(typeof d.count, 'number');
  assert.equal(typeof d.total, 'number');
  assert.ok(d.entries.length > 0);
  for (const e of d.entries) {
    assert.ok(e.id);
    assert.equal('template' in e, false, '条目模板字段应已退役');
  }
});

test('entry get：values / fieldTypes / entryFields / files', async () => {
  const e: any = await getEntry(created.id);
  for (const k of ['values', 'fieldTypes', 'entryFields', 'tables', 'files', 'mask', 'completeness', 'structure']) {
    assert.ok(k in e, `entry get 缺 ${k}`);
  }
  assert.deepEqual(keysOf(e.fieldTypes), keysOf(e.values));
  assert.equal(typeof e.completeness.ratio, 'number');
  assert.ok(Array.isArray(e.structure));
});

test('file list：分页与未引用', async () => {
  const d = await listFiles({});
  for (const k of ['count', 'total', 'totalBytes', 'unlinked', 'root', 'rootRaw', 'entries', 'page', 'files']) {
    assert.ok(k in d, `file list 缺 ${k}`);
  }
  assert.deepEqual(keysOf(d.page), ['count', 'hasMore', 'limit', 'offset', 'total']);
});

test('全类型往返：复制结构后值可原样读回', async () => {
  const first: any = await getEntry(created.id);
  const values = first.values;
  const cloned = await addEntry({ from: created.id, title: '往返测试条目', data: JSON.parse(JSON.stringify(values)) });
  const read: any = await getEntry(cloned.id);
  assert.deepEqual(Object.keys(read.values).sort(), Object.keys(values).sort());
  for (const key of Object.keys(values)) {
    if (values[key] === null) continue;
    assert.deepEqual(read.values[key], values[key], `字段 ${key} 往返后变了`);
  }
  // 克隆不复制值：结构键一致，但值全空。
  const blank = await addEntry({ from: created.id, title: '只复制结构' });
  const blankRead: any = await getEntry(blank.id);
  assert.ok(blankRead.fieldTypes['清单'], '应复制到清单字段结构');
  assert.equal(blankRead.values['清单'], null, '克隆不应复制值');
});