// 文档模式的字段适配**聚合入口**（字段架构评审 N01）。
//
// 每个字段类型的 doc 组件住在 `components/fields/<type>/doc.ts`，文档排版形态 /
// 是否 Enter 续块 / 是否禁止空块转类型，都声明在该类型的 UI manifest（manifest.tsx）。
// 本文件只从 FIELD_UI 机械聚合；不再手写 24 行 import / DOC_CONTROLS / DOC_* 名单。
import { createElement } from 'react';
import type { FieldType } from '../../../../shared/fields/types.ts';
import { canonicalFieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from './types.ts';
import { FIELD_UI_TYPES as FIELD_TYPES, FIELD_UI } from './uiManifest.ts';

/** 文档里 Enter 续块的字段类型（纯文本类）。 */
export const DOC_ENTER_TYPES: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((type) => FIELD_UI[type].doc.enter),
);

/** 不允许「空块转类型」的字段（内置 source 袋）。 */
export const DOC_CONVERT_EXCLUDED: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((type) => FIELD_UI[type].doc.convertExcluded),
);

/** 文档里按正文段落排版的字段：不显示属性名，直接占满内容列。 */
export const DOC_BODY_TYPES: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((type) => FIELD_UI[type].doc.kind === 'body'),
);

/** 文档里按「属性名 + 行内值」排版的字段：名字在左，值在右（Notion 页面属性）。 */
export const DOC_INLINE_TYPES: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((type) => FIELD_UI[type].doc.kind === 'inline'),
);

/** 文档里按「小节标题 + 整宽控件」排版的字段（表格/清单/附件等重控件）。 */
export function docKindFor(type: string): 'body' | 'inline' | 'section' {
  const key = canonicalFieldType(type);
  return (FIELD_UI as Record<string, typeof FIELD_UI[FieldType]>)[key]?.doc.kind ?? 'section';
}

/** 文档视图里的字段角色（文档块编辑器只读这份声明，不写字段类型名）。 */
export function docRoleOf(type: string): 'text' | 'media' | 'peek' | 'inline' {
  const key = canonicalFieldType(type);
  return (FIELD_UI as Record<string, typeof FIELD_UI[FieldType]>)[key]?.doc.role ?? 'inline';
}

/** 类型 → 文档适配组件（从每类型 UI manifest 机械聚合）。 */
export const DOC_CONTROLS: Record<FieldType, Control> = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, FIELD_UI[type].doc.Component]),
) as Record<FieldType, Control>;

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