// ext（条目扩展）字段：值是**这一条条目自己的**版式与字段排序（一份 JSON 文档）。
//
// 它是系统字段：面板不渲染它、人不填它——写入只有两条路：
// 面板拖块（`entry update --layout`）与命令行里的同一条入口。
// 与 table / grill 同一条纪律：**结构在值里**，字段定义不复制一份；
// 与密文无关（版式里没有秘密），所以 `sensitive` 恒为 false。
import { badInput } from '../../errors.ts';
import { sanitizeExtDoc } from '../../../shared/fields/ext/index.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, noRefs, noSubFields } from '../common.ts';

export const behavior: FieldBehavior = {
  cell: false,
  // 版式与顺序都在**值**里，字段定义不需要校验任何键。
  normalizeDef: () => {},
  coerce(def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = sanitizeExtDoc(raw);
    if (!doc) {
      throw badInput(
        `字段「${def.label}」的扩展元数据格式不对：`
        + '需要 {"v":1,"layout":{"mode":"grid","panels":[…],"groups":{…}},"order":{"fields":[…],"groups":{…}}}',
      );
    }
    return doc;
  },
  reveal: (_def, raw) => sanitizeExtDoc(raw),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    const doc = sanitizeExtDoc(value);
    if (!doc) return null;
    const groups = Object.values(doc.layout?.groups || {});
    const panels = groups.length;
    const blocks = groups.reduce((n, g) => n + Object.values(g.layouts || {}).reduce((m, l) => m + l.length, 0), 0);
    const fields = doc.order?.fields?.length || 0;
    const mapped = Object.keys(doc.order?.groups || {}).length;
    return [
      `版式 ${panels} 面板 / ${blocks} 块`,
      `字段顺序 ${fields} 项` + (mapped ? `（按 ${mapped} 个分组映射）` : ''),
    ];
  },
  // 版式里没有秘密：恒不按密文处理。
  sensitive: () => false,
  subFields: noSubFields,
};
