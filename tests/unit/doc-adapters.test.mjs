// 文档模式的字段适配表：每种 FIELD_TYPE 必须显式登记一个 doc 布局。
//
// 这条测试防的是「加了新字段类型，卡片模式能渲染、doc 模式悄悄退回默认」——
// 用户要求每个 field 都有自己的整页文档 UI。
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { FIELD_TYPES } = await import('../../src/shared/fields/types.ts');
const { DOC_ADAPTERS } = await import('../../src/web/frontend/components/fields/doc/registry.ts');
const LAYOUTS = ['paragraph', 'prose', 'inline', 'grid', 'list', 'peek', 'panel'];

test('doc 适配表覆盖所有字段类型', () => {
  assert.deepEqual(Object.keys(DOC_ADAPTERS).sort(), [...FIELD_TYPES].sort());
});

test('每个适配都有 doc 类名与已知布局', () => {
  for (const type of FIELD_TYPES) {
    const def = DOC_ADAPTERS[type];
    assert.ok(def, `${type} 缺 doc 适配`);
    assert.match(def.className, /^doc-field-/, `${type} 的 doc class 命名不对`);
    assert.ok(LAYOUTS.includes(def.layout), `${type} 的 doc layout 未知：${def.layout}`);
  }
});