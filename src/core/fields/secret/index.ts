// secret 的**加密**在写入前处理（entries/service.js 的 prepareValue，需要 vault 密钥、
// 还要识别「面板把打码值原样回传」），不属于 coerce 的纯归一；这里只做形状归一。
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import {
  coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields,
  fieldDescribe,
} from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("secret", "密文：密码、token、证件号、密钥这类敏感标量。值是一个字符串，落盘 AES-256-GCM 密文，读出默认原文、加 `--mask` 打码；键名像凭据（密码/令牌/密钥/账号…）会自动建成 secret；清单与表格的敏感列走同一条加密边界。", []),
  cell: false,
  normalizeDef: () => {},
  coerce: coerceText,
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

