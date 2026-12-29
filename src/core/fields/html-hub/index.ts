import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/html-hub/manifest.ts';
// html-hub（HTML 原型库）：值是一份自描述 JSON（多演示 × 多风格 × 编辑历史）。
//
// 与 visualize 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构；
// 后端只做「形状归一 + 读出去 + 摘要」，不在后端执行任何 HTML / JS。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';
import { formatHtmlHub, htmlHubHasContent, parseHtmlHub } from '../../../shared/fields/html-hub/index.ts';
import type { FieldBehavior, HubDoc } from '../../../shared/fields/types.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): HubDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseHtmlHub(value);
}

const defined = defineBehavior('html-hub', {

  
  cell: false,
  // 值结构全在值里（slots / history），字段定义没有要补的键。
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseHtmlHub(raw);
    if (!htmlHubHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatHtmlHub(parseHtmlHub(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
