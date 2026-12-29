import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/artifact/manifest.ts';
// artifact（AI 回答的字段化呈现）：值是一份自描述 JSON，渲染完全在 web。
//
// 后端只做「形状归一 + 读出去 + 摘要」；不把 block 拆成表、不做 schema 级联。
// 与 grill/table 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { artifactHasContent, formatArtifact, parseArtifact } from '../../../shared/fields/artifact/index.ts';
import type { ArtifactDoc, FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): ArtifactDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseArtifact(value);
}

const defined = defineBehavior('artifact', {

  
  cell: false,
  // block 的形状在值里，字段定义没有要补的键；未知 block 由前端 renderer 兜底。
  normalizeDef: () => {},
  coerce(_def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseArtifact(raw);
    if (!artifactHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatArtifact(parseArtifact(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;
