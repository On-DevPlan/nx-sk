import { mdImageIds, rewriteMdImages } from './images.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import {
  coerceText, identityReveal, isSensitiveDef, noSubFields,
  fieldDescribe,
} from '../common.ts';

export const behavior: FieldBehavior = {
  describe: fieldDescribe("md", "图文：带标题、粗体、待办、图片与 GFM 表格的 Markdown 正文。值是一段 markdown 字符串，本地图片只认 `![说明](f_xxx)` 附件 id，待办 `- [ ]` 在面板里可直接勾选写回正文；只要多行纯文本用 textarea。", []),
  cell: false,
  normalizeDef: () => {},
  coerce: coerceText,
  reveal: identityReveal,
  refs: (_def, value) => mdImageIds(value),
  remap: (_def, value, idMap) => {
    if (typeof value !== 'string') return value;
    return value.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m: string, alt: string, id: string) => (
      idMap.has(id) ? `![${alt}](${idMap.get(id)})` : m
    ));
  },
  format: (_def, value, ctx) => {
    // 图文字段：`![说明](f_x)` → `[图片: 说明] 本地路径`，否则 CLI 只吐一串 id。
    const text = rewriteMdImages(String(value), (id: string) => ctx.files?.[id] || null);
    return text.includes('\n') ? text.split('\n') : [text];
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

