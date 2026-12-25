// 顶层 select **不校验候选**（写错会被原样存下）—— 这是现状，P2 不修，
// 只由 tests/unit/fields-registry.test.ts 固定住，避免将来有人顺手加校验。
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import {
  coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields,
  fieldDescribe,
} from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("select", "单选：状态、优先级、分类这类从候选里选一个的字符串标量。值是一个字符串，options 只是面板下拉的**候选不是白名单**——候选外的真实值也能写入并显示成「当前值」；要可多选 / 自由标签用 tags，要强校验候选用 table 的 select 列。", []),
  cell: true,
  normalizeDef: () => {},
  coerce: coerceText,
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

