// 文档模式的字段适配注册表：每种 FIELD_TYPE 必须有自己的 doc 组件与正确绑定。
//
// Node 不能直接 import .tsx（控件注册表），所以这里做源码级校验：
// ① 注册表覆盖全部 FIELD_TYPE；② 每个 fields/<type>/doc.ts 绑定的是自己的控件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const registry = readFileSync(new URL('../../src/web/frontend/components/fields/doc.ts', import.meta.url), 'utf8');

test('doc 注册表覆盖所有字段类型', () => {
  const keys = [...registry.matchAll(/^\s{2}(\w+):\s*\w+/gm)].map((m) => m[1]);
  assert.deepEqual(keys.sort(), [...FIELD_TYPES].sort());
});

test('每个类型的 doc 组件绑定自己的控件（不是复制粘贴错行）', () => {
  for (const type of FIELD_TYPES) {
    const src = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/doc.ts`, import.meta.url), 'utf8');
    assert.ok(src.includes(`FIELD_CONTROLS.${type}`), `${type}/doc.ts 没有绑定 FIELD_CONTROLS.${type}`);
    assert.match(src, /data-doc-layout/, `${type}/doc.ts 缺 doc layout`);
  }
});
