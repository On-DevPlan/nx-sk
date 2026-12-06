// 文档模式的字段适配注册表：每种 FIELD_TYPE 一个独立的 doc 组件。
//
// 依赖单向：fields/<type>/doc.ts → fields/index.ts（控件注册表）；本文件只汇总并分发。
// 新增字段类型时 Record<FieldType, Control> 与 tests/unit/doc-adapters.test.mjs 都会报红。
import { createElement } from 'react';
import type { FieldType } from '../../../../shared/fields/types.ts';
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
import { DebugDoc } from './debug/doc.ts';
import { ArtifactDoc } from './artifact/doc.ts';

/** 文档里 Enter 续块的字段类型（纯文本类）。 */
export const DOC_ENTER_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'md']);

/** 不允许「空块转类型」的字段（内置 source 袋）。 */
export const DOC_CONVERT_EXCLUDED: ReadonlySet<string> = new Set(['source']);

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
  debug: DebugDoc,
  artifact: ArtifactDoc,
};

/** 文档模式字段控件：按类型分发；脏类型回退到 text（与 controlOf 同一口径）。 */
export function docComponentFor(type: string): Control {
  return DOC_CONTROLS[type as FieldType] || DOC_CONTROLS.text;
}

export function DocFieldControl(props: ControlProps) {
  const type = String(props.def?.type || 'text');
  // 与 FieldControl 同一口径：空值先归一成空串，控制器的 String(value) 才不会渲染 'undefined'。
  const value = props.value === null || props.value === undefined ? '' : props.value;
  return createElement(docComponentFor(type), { ...props, value });
}
