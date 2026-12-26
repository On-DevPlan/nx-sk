// 字段规格的**机械聚合骨架**（字段架构评审 N01）。
//
// 每个字段类型的知识住在它自己的目录：`src/shared/fields/<type>/manifest.ts`。
// 本文件只做一张 `Record<FieldType, FieldSpec>` 的显式装配与从它派生的查表函数；
// 不再写任何按类型分支的中央大表（旧 FIELD_TYPE_LABELS / FIELD_LONG_DESC /
// FIELD_GET_COMMANDS / FIELD_SCENARIOS 均已迁回各类型 manifest）。
//
// 加一种类型：在 FIELD_TYPES 与 FIELD_MANIFESTS 各加一行，少一行 tsc 报缺属性。
import type { FieldSpec, FieldType } from './types.ts';
import { FIELD_TYPES, canonicalFieldType } from './types.ts';
import { manifest as text } from './text/manifest.ts';
import { manifest as textarea } from './textarea/manifest.ts';
import { manifest as number } from './number/manifest.ts';
import { manifest as date } from './date/manifest.ts';
import { manifest as month } from './month/manifest.ts';
import { manifest as bool } from './bool/manifest.ts';
import { manifest as select } from './select/manifest.ts';
import { manifest as tags } from './tags/manifest.ts';
import { manifest as entrylist } from './entrylist/manifest.ts';
import { manifest as table } from './table/manifest.ts';
import { manifest as source } from './source/manifest.ts';
import { manifest as secret } from './secret/manifest.ts';
import { manifest as file } from './file/manifest.ts';
import { manifest as md } from './md/manifest.ts';
import { manifest as shortcut } from './shortcut/manifest.ts';
import { manifest as reference } from './reference/manifest.ts';
import { manifest as grill } from './grill/manifest.ts';
import { manifest as artifact } from './artifact/manifest.ts';
import { manifest as quick } from './quick/manifest.ts';
import { manifest as dbdesign } from './dbdesign/manifest.ts';
import { manifest as mindmap } from './mindmap/manifest.ts';
import { manifest as visualize } from './visualize/manifest.ts';
import { manifest as svgHub } from './svg-hub/manifest.ts';
import { manifest as htmlHub } from './html-hub/manifest.ts';
import { manifest as rive } from './rive/manifest.ts';
import { manifest as blender } from './blender/manifest.ts';

export const FIELD_MANIFESTS: Record<FieldType, FieldSpec> = {
  text,
  textarea,
  number,
  date,
  month,
  bool,
  select,
  tags,
  entrylist,
  table,
  source,
  secret,
  file,
  md,
  shortcut,
  reference,
  grill,
  artifact,
  quick,
  dbdesign,
  mindmap,
  visualize,
  'svg-hub': svgHub,
  'html-hub': htmlHub,
  rive,
  blender,
};

/**
 * 类型的人读标签 —— 只用于**面板下拉框**，从各类型 manifest 机械派生。
 *
 * 下拉框此前直接渲染 `md` / `tags` 这种内部 id，选类型的人得先知道内部分类。
 * 这里给中文名，渲染成「图文（可贴图）（md）」：既看得懂，也不丢 id（排查时用得上）。
 */
export const FIELD_TYPE_LABELS: Record<FieldType, string> = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, FIELD_MANIFESTS[type].label]),
) as Record<FieldType, string>;

/** 取某类型的规格 manifest；未知 / 历史脏类型退到 text（与 behaviorOf/controlOf 同口径）。 */
export function fieldSpecOf(type: unknown): FieldSpec {
  return (FIELD_MANIFESTS as Record<string, FieldSpec>)[canonicalFieldType(type)] ?? FIELD_MANIFESTS.text;
}

/** 新键类型推断要用到的 detector 清单：按 manifest 里的 detectRank 排序（同 rank 按 FIELD_TYPES 顺序）。 */
export const FIELD_DETECTORS: ReadonlyArray<{ type: FieldType; detect: (raw: unknown) => boolean }> = FIELD_TYPES
  .map((type, index) => ({ type, index, spec: FIELD_MANIFESTS[type] }))
  .filter((x) => typeof x.spec.detect === 'function')
  .sort((a, b) => (a.spec.detectRank ?? 1000) - (b.spec.detectRank ?? 1000) || a.index - b.index)
  .map((x) => ({ type: x.type, detect: x.spec.detect as (raw: unknown) => boolean }));