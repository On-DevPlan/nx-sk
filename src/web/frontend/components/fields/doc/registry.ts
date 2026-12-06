// 文档模式的**字段适配表**：每种字段类型在这里登记「在整页文档里怎么摆」。
//
// 为什么单独一张纯数据表：
//   · doc 模式不是「把卡片 UI 的边框去掉」那么简单——文本要变段落、附件要变行、
//     表格/清单要保留内部数据线、source/shortcut 要收成弱入口；
//   · 这些差异是**产品语义**，集中登记后，新增字段类型时漏掉 doc 适配会在测试里红；
//   · 渲染层（./index.tsx）只按这张表套 class / layout，不写类型特例分支。
import type { FieldType } from '../../../../../shared/fields/types.ts';

/** doc 里这一块的摆放语义（渲染层与 CSS 按它决定留白/边框）。 */
export type DocLayout = 'paragraph' | 'prose' | 'inline' | 'grid' | 'list' | 'peek' | 'panel';

export interface DocAdapterDef {
  /** 挂在块内容外层的类名（CSS 只认它，不再按字段类型写选择器）。 */
  className: string;
  /** 摆放语义；new type 必须显式选一个。 */
  layout: DocLayout;
}

/**
 * 每种字段类型的 doc 适配。**必须覆盖 FIELD_TYPES**（tests/unit/doc-adapters.test.mjs 钉住）。
 *
 * - paragraph：单行文本当段落（自动增高 textarea）。
 * - prose：多行/markdown，正文直接铺开，阅读态点击即编辑。
 * - inline：原生标量控件去边框，字号继承正文。
 * - grid：表格/结构清单，外层去卡片、内部行列线保留。
 * - list：附件/文件引用，行式列表、无灰底卡片。
 * - peek：折叠条/抽屉型字段（source / shortcut），正文只留弱入口。
 * - panel：复杂面板（grill / debug），保留自己的 peek 语义。
 */
export const DOC_ADAPTERS: Record<FieldType, DocAdapterDef> = {
  text: { className: 'doc-field-text', layout: 'paragraph' },
  textarea: { className: 'doc-field-textarea', layout: 'prose' },
  md: { className: 'doc-field-md', layout: 'prose' },
  number: { className: 'doc-field-number', layout: 'inline' },
  date: { className: 'doc-field-date', layout: 'inline' },
  month: { className: 'doc-field-month', layout: 'inline' },
  bool: { className: 'doc-field-bool', layout: 'inline' },
  select: { className: 'doc-field-select', layout: 'inline' },
  tags: { className: 'doc-field-tags', layout: 'inline' },
  secret: { className: 'doc-field-secret', layout: 'inline' },
  entrylist: { className: 'doc-field-entrylist', layout: 'grid' },
  table: { className: 'doc-field-table', layout: 'grid' },
  file: { className: 'doc-field-file', layout: 'list' },
  source: { className: 'doc-field-source', layout: 'peek' },
  shortcut: { className: 'doc-field-shortcut', layout: 'peek' },
  grill: { className: 'doc-field-grill', layout: 'panel' },
  debug: { className: 'doc-field-debug', layout: 'panel' },
};