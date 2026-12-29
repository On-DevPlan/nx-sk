import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/month/manifest.ts';
// 与 date 同一口径：顶层 month 只做「空串 = 未填」，格式校验留给表格列。
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

const defined = defineBehavior('month', {

  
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

