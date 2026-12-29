import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/visualize/manifest.ts';
// visualize（可视化卡片）：值是一份自描述 JSON，渲染完全在 web 的沙箱里。
//
// 与 artifact 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构；
// 后端只做「形状归一 + 读出去 + 摘要」，不解析 HTML、不执行任何代码。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { formatVisualize, parseVisualize, visualizeHasContent } from '../../../shared/fields/visualize/index.ts';
import type { FieldBehavior, VisualizeDoc } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): VisualizeDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseVisualize(value);
}

const defined = defineBehavior('visualize', {

  
  cell: false,
  // 片段的形状在值里，字段定义没有要补的键。
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseVisualize(raw);
    if (!visualizeHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatVisualize(parseVisualize(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
