import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/md/manifest.ts';
import { mdImageIds, rewriteMdImages } from './images.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { coerceText, identityReveal, isSensitiveDef, noSubFields } from '../common.ts';

const defined = defineBehavior('md', {

  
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
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;

