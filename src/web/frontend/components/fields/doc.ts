// 文档模式的字段适配**聚合入口**（字段架构评审 N01）。
//
// 每个字段类型的 doc 组件住在 `components/fields/<type>/doc.ts`，文档角色（text/media/peek/inline）
// 与控件本体都声明在该类型的 UI manifest（manifest.tsx）。
// 本文件只从 FIELD_UI 机械聚合；不再手写 24 行 import 清单。
// 任务 #216：旧的 DOC_* 名单（Enter 续块 / 可否转换 / body-inline-section）随 BlockBoard 的
// 文档分支一起删除——文档视图已由 components/docBoard 接管，这里只剩 `doc.role` 与控件分发。
import { createElement } from 'react';
import type { FieldType } from '../../../../shared/fields/types.ts';
import { canonicalFieldType } from '../../../../shared/fields/types.ts';
import type { Control, ControlProps } from './types.ts';
import { FIELD_UI_TYPES as FIELD_TYPES, FIELD_UI } from './uiManifest.ts';

/** 文档视图里的字段角色（文档块编辑器只读这份声明，不写字段类型名）。 */
export function docRoleOf(type: string): 'text' | 'media' | 'peek' | 'inline' {
  const key = canonicalFieldType(type);
  return (FIELD_UI as Record<string, typeof FIELD_UI[FieldType]>)[key]?.doc.role ?? 'inline';
}

/**
 * 空态要收成一个「按钮」的重字段（任务 #216 评审 P2-5）。
 *
 * 这些字段有 Peek 页、文档里按 section 渲染，但控件自己的文档呈现**在空态**仍是一段说明文案
 * （artifact / html-hub / mindmap / svg-hub / rive / visualize / dbdesign / a2ui / blender）：
 * 空着时在文档正文里就是一坨话，点开才是编辑面。所以空态统一收成 `.doc-peek-btn`。
 *
 * 三类例外：
 *   · md / textarea —— role 已是 peek，控件自己就是按钮，再包一层会变成按钮套按钮；
 *   · quick —— 空态已经是 chip（owner 例子里的 quickask 块）；
 *   · table —— 多维表格必须就地改单元格（owner 口径），不能退成按钮。
 */
export function docEmptyChipOf(type: string): boolean {
  const key = canonicalFieldType(type);
  const ui = (FIELD_UI as Record<string, typeof FIELD_UI[FieldType]>)[key];
  if (!ui) return false;
  if (ui.doc.kind !== 'section') return false;
  if (ui.caps?.peek !== true) return false;
  if (ui.doc.role === 'peek' || ui.doc.role === 'media') return false;
  return key !== 'table' && key !== 'quick';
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