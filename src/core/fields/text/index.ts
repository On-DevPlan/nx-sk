import type { FieldBehavior } from '../../../shared/fields/types.ts';
import {
  coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields,
  fieldDescribe,
} from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("text", "单行文本：姓名、标题、编号、链接、型号这类「一行短值」的标量。值是一个字符串，不解析 Markdown、也没有多行排版语义；要成段纯文本用 textarea，要标题/待办/图片的 Markdown 用 md，要横切分类用 tags。", []),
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

