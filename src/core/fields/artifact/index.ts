// artifact（AI 回答的字段化呈现）：值是一份自描述 JSON，渲染完全在 web。
//
// 后端只做「形状归一 + 读出去 + 摘要」；不把 block 拆成表、不做 schema 级联。
// 与 grill/table 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import { artifactHasContent, formatArtifact, parseArtifact } from '../../../shared/fields/artifact/index.ts';
import type { ArtifactDoc, FieldBehavior } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields, fieldDescribe } from '../common.ts';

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

export const behavior: FieldBehavior = {
  describe: fieldDescribe("artifact", "AI 回答：一段受约束的结构化 block 数组（标题 / 指标 / 表格 / 时间线等），带 title / summary / tags 元信息。主页只露摘要卡，正文在 Peek 按块渲染器展示，未知块类型自动降级成文本；自由形状或要交互的卡片用 visualize。", []),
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
};
