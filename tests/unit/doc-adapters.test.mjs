// 文档模式的字段适配注册表：每种 FIELD_TYPE 必须有自己的 doc 组件与正确绑定。
//
// Node 不能直接 import .tsx（控件注册表），所以这里做源码级校验：
// ① 注册表覆盖全部 FIELD_TYPE；② 每个 fields/<type>/doc.ts 绑定的是自己的控件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const { FIELD_TYPES } = await import('../../src/core/fields/registry.ts');
const registry = readFileSync(new URL('../../src/web/frontend/components/fields/doc.ts', import.meta.url), 'utf8');
const uiAggregate = readFileSync(new URL('../../src/web/frontend/components/fields/uiManifest.ts', import.meta.url), 'utf8');

test('doc 聚合覆盖所有字段类型，且来自每类型 UI manifest（自动发现，不再中央手写 24 行 import）', () => {
  assert.match(uiAggregate, /import\.meta\.glob<\{ ui\?: FieldUiManifest \}>\('\.\/\*\/manifest\.tsx', \{ eager: true \}\)/, 'uiManifest 应用 Vite glob 自动发现 UI manifest');
  assert.equal(/from '\.\/[\w-]+\/manifest\.tsx'/.test(uiAggregate), false, 'uiManifest.ts 不再手写每类型 manifest import');
  for (const type of FIELD_TYPES) {
    const manifest = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/manifest.tsx`, import.meta.url), 'utf8');
    assert.match(manifest, new RegExp(`\\btype:\\s*'${type.replace(/-/g, '\\-')}'`), `${type}/manifest.tsx 应自己声明 type`);
  }
  assert.match(registry, /FIELD_UI/, 'doc.ts 应从 FIELD_UI 机械派生');
  assert.equal(/from '\.\/[\w-]+\/doc\.ts'/.test(registry), false, 'doc.ts 不再手写每类型 doc.ts import');
  assert.equal(/export const DOC_CONTROLS[^=]*=\s*Object\.fromEntries/.test(registry), true, 'DOC_CONTROLS 应从 FIELD_UI 机械派生');
});

// 任务 #204：manifest 只 eager 声明元数据，控件 / doc 实现经 lazyControl 按需加载
// （把过大 glob 拆开，避免所有字段实现 + 大依赖压进入口 chunk）。
const controlNameOf = (manifest) =>
  (manifest.match(/^\s{2}Control:\s*lazyControl\(\(\) => import\('\.\/index\.tsx'\)\.then\(\(m\) => m\.(\w+)\)\),/m) || [])[1];
const docNameOf = (manifest) =>
  (manifest.match(/Component:\s*lazyControl\(\(\) => import\('\.\/doc\.ts'\)\.then\(\(m\) => m\.(\w+)\)\)/) || [])[1];

test('UI manifest 把每个类型映射到自己目录导出的控件与 doc 组件', () => {
  for (const type of FIELD_TYPES) {
    const manifest = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/manifest.tsx`, import.meta.url), 'utf8');
    const controlName = controlNameOf(manifest);
    assert.ok(controlName, `${type}: manifest 缺 lazyControl 加载自己目录的 Control`);
    assert.ok(manifest.includes(`import('./index.tsx')`) && manifest.includes(controlName),
      `${type}: UI manifest 应懒加载并使用自己目录的控件 ${controlName}`);
    const docName = docNameOf(manifest);
    assert.ok(docName, `${type}: manifest 缺 lazyControl 加载自己目录的 doc.Component`);
    const docSrc = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/doc.ts`, import.meta.url), 'utf8');
    assert.ok(new RegExp(`export function ${docName}\\b`).test(docSrc), `${type}: manifest 的 doc.Component 应指向本目录 doc.ts 导出的组件`);
  }
});

test('每个类型的 doc 组件绑定自己的控件（或提供自定义文档渲染）', () => {
  // 标量属性的 doc 形态与表单控件差异太大（打码/胶囊/标签/复选），
  // 这几类在自己的 doc.ts 里直接渲染，不套自己的控件；其余类型必须绑定自己目录的控件。
  const CUSTOM = new Set(['secret', 'tags', 'select', 'bool']);
  for (const type of FIELD_TYPES) {
    const src = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/doc.ts`, import.meta.url), 'utf8');
    assert.match(src, /data-doc-layout/, `${type}/doc.ts 缺 doc layout`);
    if (CUSTOM.has(type)) {
      assert.ok(!src.includes('FIELD_CONTROLS.'), `${type}/doc.ts 是自定义文档渲染，不应再套控件`);
      assert.ok(!src.includes('./index.tsx'), `${type}/doc.ts 是自定义文档渲染，不应 import 自己目录控件`);
      continue;
    }
    const manifest = readFileSync(new URL(`../../src/web/frontend/components/fields/${type}/manifest.tsx`, import.meta.url), 'utf8');
    const controlName = controlNameOf(manifest);
    assert.ok(src.includes(`from './index.tsx'`), `${type}/doc.ts 应直接 import 自己目录控件（去掉对中央 FIELD_CONTROLS 的环依赖）`);
    assert.ok(src.includes(controlName), `${type}/doc.ts 没有绑定自己目录的控件 ${controlName}`);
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
