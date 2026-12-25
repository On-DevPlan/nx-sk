// 与 date 同一口径：顶层 month 只做「空串 = 未填」，格式校验留给表格列。
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import {
  coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields,
  fieldDescribe,
} from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("month", "月份：账单月、账期、入职月、统计月等「只到年月」的标量。值是 `YYYY-MM` 形式的字符串；具体某一天用 date，起止月份用两个 month 字段，多行月份与金额用 table 的 month 列。", []),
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

