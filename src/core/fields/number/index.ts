import { badInput } from '../../errors.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields, fieldDescribe } from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("number", "数字：工时、数量、金额、评分等需要合计 / 排序 / 比较的标量。值按 number 读写，非数字输入（如「两小时」）当场报错拒绝；单位写进字段名或表列 unit，不要混进值里；要公式列与表尾统计用 table。", []),
  cell: true,
  normalizeDef: () => {},
  coerce(def, raw) {
    const n = Number(String(raw).trim());
    if (!Number.isFinite(n)) throw badInput(`字段「${def.label}」需要数字，收到 ${JSON.stringify(raw)}`);
    return n;
  },
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

