import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/a2ui/manifest.ts';
// a2ui（A2UI 组件面）：值是一份 surface 快照 JSON（components + dataModel），渲染完全在 web。
//
// 后端只做「形状归一 + 读出去 + 摘要」：不校验组件 props 是否合 catalog schema
// （那是面板里官方 MessageProcessor 的事），不做 schema 级联。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { a2uiHasContent, formatA2ui, parseA2ui } from '../../../shared/fields/a2ui/index.ts';
import type { A2uiDoc, FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): A2uiDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseA2ui(value);
}

const defined = defineBehavior('a2ui', {
  cell: false,
  // surface 的形状在值里（components + dataModel），字段定义没有要补的键。
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseA2ui(raw);
    if (!a2uiHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatA2ui(parseA2ui(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
