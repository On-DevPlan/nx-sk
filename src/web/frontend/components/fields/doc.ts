// 文档模式的字段适配注册表：每种 FIELD_TYPE 一个独立的 doc 组件。
//
// 依赖单向：fields/<type>/doc.ts → fields/index.ts（控件注册表）；本文件只汇总并分发。
// 新增字段类型时 Record<FieldType, Control> 与 tests/unit/doc-adapters.test.mjs 都会报红。
import { createElement } from 'react';
import type { FieldType } from '../../../../shared/fields/types.ts';
import { canonicalFieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from './types.ts';
import { TextDoc } from './text/doc.ts';
import { TextareaDoc } from './textarea/doc.ts';
import { MdDoc } from './md/doc.ts';
import { NumberDoc } from './number/doc.ts';
import { DateDoc } from './date/doc.ts';
import { MonthDoc } from './month/doc.ts';
import { BoolDoc } from './bool/doc.ts';
import { SelectDoc } from './select/doc.ts';
import { TagsDoc } from './tags/doc.ts';
import { SecretDoc } from './secret/doc.ts';
import { EntryListDoc } from './entrylist/doc.ts';
import { TableDoc } from './table/doc.ts';
import { FileDoc } from './file/doc.ts';
import { SourceDoc } from './source/doc.ts';
import { ShortcutDoc } from './shortcut/doc.ts';
import { GrillDoc } from './grill/doc.ts';
import { ReferenceDoc } from './reference/doc.ts';
import { ArtifactDoc } from './artifact/doc.ts';
import { QuickDoc } from './quick/doc.ts';
import { DbDesignDoc } from './dbdesign/doc.ts';
import { MindMapDoc } from './mindmap/doc.ts';
import { VisualizeDoc } from './visualize/doc.ts';
import { SvgHubDoc } from './svg-hub/doc.ts';
import { HtmlHubDoc } from './html-hub/doc.ts';

/** 文档里 Enter 续块的字段类型（纯文本类）。 */
export const DOC_ENTER_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'md']);

/** 不允许「空块转类型」的字段（内置 source 袋）。 */
export const DOC_CONVERT_EXCLUDED: ReadonlySet<string> = new Set(['source']);

/** 文档里按正文段落排版的字段：不显示属性名，直接占满内容列。 */
export const DOC_BODY_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'md']);

/** 文档里按「属性名 + 行内值」排版的字段：名字在左，值在右（Notion 页面属性）。 */
export const DOC_INLINE_TYPES: ReadonlySet<string> = new Set([
  'number', 'date', 'month', 'bool', 'select', 'tags', 'secret',
  'source', 'shortcut', 'reference', 'grill',
]);

/** 文档里按「小节标题 + 整宽控件」排版的字段（表格/清单/附件等重控件）。 */
export function docKindFor(type: string): 'body' | 'inline' | 'section' {
  if (DOC_BODY_TYPES.has(type)) return 'body';
  if (DOC_INLINE_TYPES.has(type)) return 'inline';
  return 'section';
}

export const DOC_CONTROLS: Record<FieldType, Control> = {
  text: TextDoc,
  textarea: TextareaDoc,
  md: MdDoc,
  number: NumberDoc,
  date: DateDoc,
  month: MonthDoc,
  bool: BoolDoc,
  select: SelectDoc,
  tags: TagsDoc,
  secret: SecretDoc,
  entrylist: EntryListDoc,
  table: TableDoc,
  file: FileDoc,
  source: SourceDoc,
  shortcut: ShortcutDoc,
  grill: GrillDoc,
  reference: ReferenceDoc,
  artifact: ArtifactDoc,
  quick: QuickDoc,
  dbdesign: DbDesignDoc,
  mindmap: MindMapDoc,
  visualize: VisualizeDoc,
  'svg-hub': SvgHubDoc,
  'html-hub': HtmlHubDoc,
};

/** 文档模式字段控件：按类型分发；脏类型回退到 text（与 controlOf 同一口径）。 */
export function docComponentFor(type: string): Control {
  return DOC_CONTROLS[canonicalFieldType(type)] || DOC_CONTROLS.text;
}

export function DocFieldControl(props: ControlProps) {
  const type = String(props.def?.type || 'text');
  // 与 FieldControl 同一口径：空值先归一成空串，控制器的 String(value) 才不会渲染 'undefined'。
  const value = props.value === null || props.value === undefined ? '' : props.value;
  return createElement(docComponentFor(type), { ...props, value });
}
