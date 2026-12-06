// 文档模式的**字段适配注册表**：每种 FIELD_TYPE 一个独立的 doc 组件。
//
// 为什么不是一张 metadata 表：doc 模式需要真正的每类型 UI（text 段落 / prose / 表格网格 /
// 附件行 / peek 入口），metadata + 全局 CSS 会让新类型直接「蹭」默认样式，漏适配不可见。
// 这里用 Record<FieldType, Control>，新增类型时 tsc 与单测都会当场报红。
import type { FieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from '../fields/types.ts';
import { TextDoc } from '../fields/text/doc.tsx';
import { TextareaDoc } from '../fields/textarea/doc.tsx';
import { MdDoc } from '../fields/md/doc.tsx';
import { NumberDoc } from '../fields/number/doc.tsx';
import { DateDoc } from '../fields/date/doc.tsx';
import { MonthDoc } from '../fields/month/doc.tsx';
import { BoolDoc } from '../fields/bool/doc.tsx';
import { SelectDoc } from '../fields/select/doc.tsx';
import { TagsDoc } from '../fields/tags/doc.tsx';
import { SecretDoc } from '../fields/secret/doc.tsx';
import { EntryListDoc } from '../fields/entrylist/doc.tsx';
import { TableDoc } from '../fields/table/doc.tsx';
import { FileDoc } from '../fields/file/doc.tsx';
import { SourceDoc } from '../fields/source/doc.tsx';
import { ShortcutDoc } from '../fields/shortcut/doc.tsx';
import { GrillDoc } from '../fields/grill/doc.tsx';
import { DebugDoc } from '../fields/debug/doc.tsx';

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

/** 文档模式字段控件：按类型取独立 doc 组件；缺适配由 Record 在编译期拦住。 */
export function DocFieldControl(props: ControlProps) {
  const type = String(props.def?.type || 'text') as FieldType;
  return DOC_CONTROLS[type](props);
}
