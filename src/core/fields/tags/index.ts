import { badInput } from '../../errors.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields, fieldDescribe } from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("tags", "多值标签：客户、部署、论文等可横切的分类集合。值是字符串数组，CLI 用 `、` / `,` / `;` / 空白分隔，逐项 trim、去空、不去重，`maxItems` 可限上限；单值枚举用 select，条目自己的一句说明用条目 desc 属性。", []),
  cell: true,
  normalizeDef: () => {},
  coerce(def, raw) {
    const list = (Array.isArray(raw) ? raw.map(String) : String(raw).split(/[,，、;；\s]+/))
      .map((x) => x.trim()).filter(Boolean);
    if (def.maxItems && list.length > def.maxItems) {
      throw badInput(`字段「${def.label}」最多 ${def.maxItems} 项，收到 ${list.length} 项`);
    }
    return list;
  },
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

