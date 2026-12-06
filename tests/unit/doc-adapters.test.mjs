// 文档模式的字段适配注册表：每种 FIELD_TYPE 必须有自己的 doc 组件。
//
// 防「加了新字段类型，卡片模式能渲染、doc 模式悄悄退回默认」——用户要求每个 field
// 都有自己的整页文档 UI。这里做源码级覆盖检查；组件签名由 tsc 的 Record 兜底。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const registry = readFileSync(new URL('../../src/web/frontend/components/docField/registry.tsx', import.meta.url), 'utf8');

test('doc 适配注册表覆盖所有字段类型', () => {
  for (const type of FIELD_TYPES) {
    assert.match(registry, new RegExp(`^\\s{2}${type}:\\s*\\w+`, 'm'), `${type} 缺独立的 doc 组件`);
  }
  const keys = [...registry.matchAll(/^\s{2}(\w+):\s*\w+/gm)].map((m) => m[1]);
  assert.deepEqual(keys.sort(), [...FIELD_TYPES].sort());
});