import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/blender/manifest.ts';
// blender（Blender 建模）：值是一份自描述 JSON（多模型 × 多风格 × 编辑历史 + base64 资产引用）。
//
// 与 visualize / html-hub 同一条纪律：结构化内容存 JSON，后端只做「形状归一 + 读出去 +
// 摘要」，不解析 .glb / .blend、不执行任何代码；面板预览在沙箱 iframe 里跑。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { formatBlender, parseBlender, blenderHasContent } from '../../../shared/fields/blender/index.ts';
import type { BinaryAssetDoc } from '../../../shared/binary-asset.ts';
import type { FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): BinaryAssetDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseBlender(value);
}

const defined = defineBehavior('blender', {
  cell: false,
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseBlender(raw);
    if (!blenderHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatBlender(parseBlender(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
