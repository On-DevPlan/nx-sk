// 文档模式的字段适配注册表：每种 FIELD_TYPE 一个独立的 doc 组件。
//
// 依赖单向：fields/<type>/doc.tsx → fields/index.ts（控件注册表）；本文件只汇总并分发。
// 新增字段类型时 Record<FieldType, Control> 与 tests/unit/doc-adapters.test.mjs 都会报红。
import type { FieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from './types.ts';
import { TextDoc } from './text/doc.tsx';
import { TextareaDoc } from './textarea/doc.tsx';
import { MdDoc } from './md/doc.tsx';
import { NumberDoc } from './number/doc.tsx';
import { DateDoc } from './date/doc.tsx';
import { MonthDoc } from './month/doc.tsx';
import { BoolDoc } from './bool/doc.tsx';
import { SelectDoc } from './select/doc.tsx';
import { TagsDoc } from './tags/doc.tsx';
import { SecretDoc } from './secret/doc.tsx';
import { EntryListDoc } from './entrylist/doc.tsx';
import { TableDoc } from './table/doc.tsx';
import { FileDoc } from './file/doc.tsx';
import { SourceDoc } from './source/doc.tsx';
import { ShortcutDoc } from './shortcut/doc.tsx';
import { GrillDoc } from './grill/doc.tsx';
import { DebugDoc } from './debug/doc.tsx';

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
};

/** 文档模式字段控件：按类型分发；脏类型回退到 text（与 controlOf 同一口径）。 */
export function DocFieldControl(props: ControlProps) {
  const type = String(props.def?.type || 'text') as FieldType;
  const Control = DOC_CONTROLS[type] || DOC_CONTROLS.text;
  return Control(props);
}
