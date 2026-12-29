// 面板侧的**字段 UI 聚合入口**（字段架构评审 N01）。
//
// 每个字段类型的面板知识（控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单附加动作）
// 住在自己的 `components/fields/<type>/manifest.tsx`；这里只做机械聚合与对外查表函数，
// 不再有按类型逐行手写的 CAP / GLYPHS / FIELD_LIST_COUNT / FIELD_MENU_EXTRAS 表。
//
// 字段类型清单由各目录 manifest 自己声明、Vite `import.meta.glob` 自动发现（见 uiManifest.ts）；
// 运行时 `controlOf()` 另兜底到 TextControl（历史脏类型不白屏）。
import type { ReactNode } from 'react';
import type { FieldType } from '../../../../shared/fields/types.ts';
import { canonicalFieldType } from '../../../../shared/fields/types.ts';
import type { Control } from './types.ts';
import {
  DEFAULT_CAPABILITY,
  type FieldCapability,
  type FieldListCount,
  type FieldMenuExtra,
} from './manifest.ts';
import { FIELD_UI_TYPES as FIELD_TYPES, FIELD_UI } from './uiManifest.ts';

export type { FieldCapability, FieldListCount, FieldMenuExtra };

/** 类型 → 控件（从每类型 UI manifest 机械聚合）。 */
export const FIELD_CONTROLS: Record<FieldType, Control> = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, FIELD_UI[type].Control]),
) as Record<FieldType, Control>;

/**
 * 类型 → 能力表（默认值 + 每类型 manifest 的差异项）。页面只读这张表，
 * 不再自己写 `type === 'source'` 这类分支。
 */
export const FIELD_CAPS: Record<FieldType, FieldCapability> = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, { ...DEFAULT_CAPABILITY, ...FIELD_UI[type].caps }]),
) as Record<FieldType, FieldCapability>;

/** 未知类型（历史脏数据）按 text 的能力处理，与 `controlOf` 的兜底同一口径。 */
export function capsOf(type: string): FieldCapability {
  return (FIELD_CAPS as Record<string, FieldCapability>)[canonicalFieldType(type)] ?? FIELD_CAPS.text;
}

/** 这个字段类型有没有 Peek 子页（能力表唯一真相）。 */
export function hasPeekOf(type: string): boolean {
  return capsOf(type).peek;
}

/**
 * 找一个字段定义里的**内置乱入袋**（source）。
 * 页面（命令输入条等「挂在袋上」的 UI）通过它找袋，不写 `type === 'source'`。
 */
export function bagDefOf<T extends { type: string }>(defs: T[] | null | undefined): T | undefined {
  return (defs || []).find((d) => capsOf(d.type).builtinBag);
}

/** 类型 → 列表行计数读法（只收 manifest 给了 listCount 的类型）。 */
export const FIELD_LIST_COUNT: Partial<Record<FieldType, (value: unknown) => FieldListCount | null>> = Object.fromEntries(
  FIELD_TYPES.filter((type) => typeof FIELD_UI[type].listCount === 'function')
    .map((type) => [type, FIELD_UI[type].listCount]),
) as Partial<Record<FieldType, (value: unknown) => FieldListCount | null>>;

/** 取某类型的计数摘要读法；没有的类型返回 null（列表行就不画那枚 tag）。 */
export function listCountOf(type: string): ((value: unknown) => FieldListCount | null) | null {
  return (FIELD_LIST_COUNT as Record<string, (value: unknown) => FieldListCount | null>)[type] ?? null;
}

/**
 * 自己已经画了字段名与说明的控件（壳里就不要再画一遍块头文字，
 * 也不该为它留一条空行 —— 那正是「看起来套了两层」的来源）。
 *
 * 从能力表派生，不再单独维护第二份名单：`selfHead` 只有一处声明。
 * 壳不认识任何字段类型（tests/unit/ui-modularity 钉住这条边界）。
 */
export const SELF_HEAD_TYPES: ReadonlySet<string> = new Set(
  FIELD_TYPES.filter((t) => FIELD_CAPS[t].selfHead),
);

/** 类型 → 「⋯」菜单专属动作（如 file 的「换一个文件」「打开附件中心」）。 */
const FIELD_MENU_EXTRAS: Partial<Record<FieldType, (key: string) => FieldMenuExtra[]>> = Object.fromEntries(
  FIELD_TYPES.filter((type) => typeof FIELD_UI[type].menuExtras === 'function')
    .map((type) => [type, FIELD_UI[type].menuExtras]),
) as Partial<Record<FieldType, (key: string) => FieldMenuExtra[]>>;

export function fieldMenuExtrasOf(def: { type: string; key: string }): FieldMenuExtra[] {
  const fn = (FIELD_MENU_EXTRAS as Record<string, ((key: string) => FieldMenuExtra[]) | undefined>)[canonicalFieldType(def.type)];
  return fn ? fn(String(def.key)) : [];
}

/** 类型 → SVG 字形（从每类型 UI manifest 聚合；图标组件只读这一份）。 */
export const FIELD_GLYPHS: Record<FieldType, ReactNode> = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, FIELD_UI[type].glyph]),
) as Record<FieldType, ReactNode>;

/**
 * 取某类型的控件。类型不在清单里（历史脏数据）时退到单行文本 ——
 * 与重构前 `fieldEditor` 最后一支 `return <input type="text">` 的可见行为一致。
 * 旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124）。
 */
export function controlOf(type: string): Control {
  return (FIELD_CONTROLS as Record<string, Control>)[canonicalFieldType(type)] ?? FIELD_CONTROLS.text;
}