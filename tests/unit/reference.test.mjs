// 任务 #124：reference 字段的 URL 定位 + 旧名 debug 兼容。
// 钉住三件事：URL 白名单与丢弃规则、别名收口、URL 不冒充附件引用/不查库。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTempHome } from '../helpers.mjs';

await useTempHome('nx-sk-reference-');

const { FIELD_TYPES, canonicalFieldType } = await import('../../src/shared/fields/types.ts');
const { parseRefUrl, isRefUrl } = await import('../../src/shared/ref.ts');
const { behaviorOf, FIELD_BEHAVIOR } = await import('../../src/core/fields/registry.ts');
const { sealOf } = await import('../../src/core/fields/seal.ts');
const { resolveLocator, resolveBatch } = await import('../../src/modules/resources/service.ts');

const def = { key: 'refs', label: '引用', type: 'reference' };
const b = () => behaviorOf('reference');

test('FIELD_TYPES 用 reference（旧名 debug 不再出现在清单里）', () => {
  assert.ok(FIELD_TYPES.includes('reference'));
  assert.equal(FIELD_TYPES.includes('debug'), false);
  assert.equal(FIELD_BEHAVIOR.reference, b());
});

test('canonicalFieldType：debug → reference，未知类型原样返回（由各 Of 兜底到 text）', () => {
  assert.equal(canonicalFieldType('debug'), 'reference');
  assert.equal(canonicalFieldType('reference'), 'reference');
  assert.equal(canonicalFieldType('text'), 'text');
  assert.equal(canonicalFieldType('no-such-type'), 'no-such-type');
});

test("旧名收口：behaviorOf / sealOf('debug') 与 reference 是同一实现", () => {
  assert.equal(behaviorOf('debug'), behaviorOf('reference'));
  assert.equal(sealOf('debug'), sealOf('reference'));
  assert.ok(sealOf('reference'), 'reference 有类型级 seal hook');
});

test('parseRefUrl：只认 http / https / file，脏输入返回 null 不抛', () => {
  assert.deepEqual(parseRefUrl('https://example.com/a?b=1#c'), {
    kind: 'url', scheme: 'https', href: 'https://example.com/a?b=1#c',
  });
  assert.equal(parseRefUrl('http://localhost:8080/x')?.scheme, 'http');
  assert.equal(parseRefUrl('file:///C:/Users/me/文档/a.txt')?.scheme, 'file');
  for (const bad of [
    'javascript:alert(1)', 'data:text/html,x', 'mailto:a@b.c', 'ftp://x/y',
    'C:\\Users\\me\\a.txt', '/absolute/path', 'http://', '', undefined, null, 42,
    `https://x/${'a'.repeat(4096)}`,
  ]) {
    assert.equal(parseRefUrl(bad), null, `不该认作 URL: ${String(bad)}`);
    assert.equal(isRefUrl(bad), false);
  }
});

test('coerce：http/https/file 与 nx-sk:// locator 共存，非法项进 warnings 不炸', () => {
  const doc = b().coerce(def, [
    'https://example.com/a',
    'file:///C:/x/y.txt',
    'nx-sk://entry/e_1',
    'javascript:alert(1)',
    'nx-sk://template/t_1',
  ]);
  assert.deepEqual(doc.refs, [
    'https://example.com/a',
    'file:///C:/x/y.txt',
    'nx-sk://entry/e_1',
  ]);
  assert.equal(doc.warnings.length, 2);
  assert.match(doc.warnings.join(' '), /javascript:alert\(1\)/);
  assert.match(doc.warnings.join(' '), /结构引用不支持/);
});

test('coerce：单个 URL 串 / JSON 文档 / 去重 / 空字符串', () => {
  assert.deepEqual(b().coerce(def, 'https://a.test/'), { v: 1, refs: ['https://a.test/'] });
  assert.deepEqual(b().coerce(def, { v: 1, refs: ['https://a.test/', 'https://a.test/'] }), {
    v: 1, refs: ['https://a.test/'],
  });
  assert.deepEqual(b().coerce(def, ''), { v: 1, refs: [] });
});

test('refs() 不把 URL 当附件引用（附件中心/导出口径不变）', () => {
  const value = {
    v: 1,
    refs: ['https://x/y', 'file:///C:/z.txt', 'nx-sk://file/f_probe', 'nx-sk://entry/e_1'],
  };
  assert.deepEqual(b().refs(def, value), ['f_probe']);
});

test('format() 计数 + 原样列出 URL 与 locator，warnings 有台账', () => {
  const value = { v: 1, refs: ['https://x/y', 'nx-sk://entry/e_1'], warnings: ['bad'] };
  assert.deepEqual(b().format(def, value, {}), [
    '引用 2 个资源',
    '  https://x/y',
    '  nx-sk://entry/e_1',
    '  [引用已忽略] bad',
  ]);
  assert.equal(b().sensitive(def), false);
});

test('resolveLocator / resolveBatch：URL 直接返回 url kind，不查库、不抛', async () => {
  const r = await resolveLocator('https://example.com/doc');
  assert.equal(r.kind, 'url');
  assert.equal(r.exists, true);
  assert.equal(r.href, 'https://example.com/doc');
  assert.deepEqual(r.aliases, []);

  const batch = await resolveBatch({ refs: ['file:///C:/x.txt', 'javascript:alert(1)', 'nx-sk://entry/no_such'] });
  assert.equal(batch.count, 3);
  assert.equal(batch.items[0].ok, true);
  assert.equal(batch.items[0].info.kind, 'url');
  assert.equal(batch.items[1].ok, false, '非白名单 scheme 坏链不抛');
  assert.equal(batch.items[2].ok, false, '不存在的内部 locator 坏链不抛');
});

test('seal hook：旧名 debug 的写入也走 reference 的 coerce（URL 照收）', async () => {
  const doc = await sealOf('debug')({ def, raw: 'http://localhost/x' });
  assert.deepEqual(doc, { v: 1, refs: ['http://localhost/x'] });
});
