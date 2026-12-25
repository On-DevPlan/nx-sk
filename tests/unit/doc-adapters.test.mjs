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
  const keys = [...registry.matchAll(/^\s{2}(?:'([\w-]+)'|(\w+)):\s*\w+/gm)].map((m) => m[1] || m[2]);
  assert.deepEqual(keys.sort(), [...FIELD_TYPES].sort());
});

test('注册表把每个类型映射到自己文件导出的组件', () => {
  for (const type of FIELD_TYPES) {
    const importLine = registry.split(/\n/).find((ln) => ln.includes(`./${type}/doc.ts`));
    assert.ok(importLine, `${type} 的 doc 组件没有被 doc.ts 引用`);
    const name = (importLine.match(/\{ (\w+) \}/) || [])[1];
    assert.ok(name, `${type} 的 import 解析失败`);
    const mapLine = registry.split(/\n/).find((ln) => {
      const t = ln.trim();
      return t.startsWith(`${type}:`) || t.startsWith(`'${type}':`);
    });
    assert.ok(mapLine && mapLine.includes(name), `${type} 的注册表映射指向了别的组件`);
  }
});

test('每个类型的 doc 组件绑定自己的控件（或提供自定义文档渲染）', () => {
  // 标量属性的 doc 形态与表单控件差异太大（打码/胶囊/标签/复选），
  // 这几类在自己的 doc.ts 里直接渲染，不套 FIELD_CONTROLS；其余类型必须绑定自己的控件。
  const CUSTOM = new Set(['secret', 'tags', 'select', 'bool']);
  for (const type of FIELD_TYPES) {
    const src = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/doc.ts`, import.meta.url), 'utf8');
    assert.match(src, /data-doc-layout/, `${type}/doc.ts 缺 doc layout`);
    if (CUSTOM.has(type)) {
      assert.ok(!src.includes('FIELD_CONTROLS.'), `${type}/doc.ts 是自定义文档渲染，不应再套控件`);
      continue;
    }
    assert.ok(src.includes(`FIELD_CONTROLS.${type}`) || src.includes(`FIELD_CONTROLS['${type}']`), `${type}/doc.ts 没有绑定 FIELD_CONTROLS.${type}`);
  }
});

test('doc 模式 panel chip 去边框规则与文档一致', () => {
  const css = readFileSync(new URL('../../src/web/frontend/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.doc-field\[data-doc-layout="panel"\] \.dbg-chip/, 'debug doc chip 缺去边框规则');
  assert.match(css, /\.doc-field\[data-doc-layout="panel"\] \.grill-chip/, 'grill doc chip 缺去边框规则');
});

test('docs/field-notion-ux.md 覆盖每种字段的场景与 Notion 对照', () => {
  const doc = readFileSync(new URL('../../docs/field-notion-ux.md', import.meta.url), 'utf8');
  const sections = doc.split(/^## \d+\. /m).slice(1);
  assert.equal(sections.length, FIELD_TYPES.length, '字段小节数量应与 FIELD_TYPES 一致');
  for (const type of FIELD_TYPES) {
    const section = sections.find((s) => s.startsWith(`\`${type}\``));
    assert.ok(section, `${type} 缺场景/Notion 对照小节`);
    for (const part of ['**实际场景**', '**如果在 Notion 当中存在，应该的用户体验形态是**', '**nx-sk 的形态**', '**两种模式**', '**适配理由**']) {
      assert.ok(section.includes(part), `${type} 缺「${part}」`);
    }
    if (type === 'file') {
      // 附件「被引用」的口径由 fileReferences 决定：file / md / source / reference 都算，不能只写 file 字段。
      for (const kind of ['`file` 字段', '`md` 正文图片', '`source` 资料袋', '`reference`']) {
        assert.ok(section.includes(kind), `file 小节缺引用口径：${kind}`);
      }
    }
  }
});
