import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/date/manifest.ts';
// date 与 month 在**顶层字段**上不校验格式（历史数据接受 2026/10/30 这类写法）；
// 严格的 2026-10-29 / 2026-10 只在表格列上生效（见 shared/table.js 的 coerceCell）。
// 这是既有行为，P2 只做搬家，不在这里顺手收紧。
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

const defined = defineBehavior('date', {

  
  cell: true,
  normalizeDef: () => {},
  coerce: coerceText,
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;

