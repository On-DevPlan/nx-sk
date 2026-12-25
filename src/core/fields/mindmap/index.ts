// mindmap（思维导图）：值是一份自描述的节点树 JSON（根节点 + 可选箭头 / 摘要）。
//
// 后端只做「形状归一 + 读出去 + 人读摘要」；可拖拽画布在 web（Mind Elixir），
// Markdown 互转在 shared（面板与 CLI 共用同一份纯函数）。
// 与 dbdesign / quick 同一条纪律：结构化内容存 JSON，字段定义不复制一份值结构。
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import {
  MINDMAP_DIRECTIONS, formatMindMap, mindMapHasContent, parseMindMap,
} from '../../../shared/fields/mindmap/index.ts';
import type { MindMapDirection } from '../../../shared/fields/mindmap/index.ts';
import type { FieldBehavior, MindMapDoc } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields, fieldDescribe } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): MindMapDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseMindMap(value);
}

export const behavior: FieldBehavior = {
  describe: fieldDescribe("mindmap", "思维导图：Mind Elixir 的节点树 JSON（topic / children / note / tags 等），带标题与方向。主页只露入口卡，画布编辑在 Peek 子页；支持与 Markdown 大纲互转（`mindmap import / export`），改图先 get、保留 id 再整体 set。", [{"cli":"mindmap get","summary":"读节点树与规模摘要"},{"cli":"mindmap set","summary":"整份写入节点树 JSON"},{"cli":"mindmap import","summary":"从 Markdown 大纲导入"},{"cli":"mindmap export","summary":"导出成 Markdown 大纲"}]),
  cell: false,
  // 方向只是新建时的种子；节点树全在值里，字段定义没有要补的键。
  normalizeDef(_raw, def) {
    if (!def || typeof def !== 'object') return;
    if (def.direction === undefined) return;
    const direction = Number(def.direction) as MindMapDirection;
    if ((MINDMAP_DIRECTIONS as readonly number[]).includes(direction)) def.direction = direction;
    else delete def.direction;
  },
  coerce(def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const doc = parseMindMap(raw);
    // 新建字段可能带一个默认方向：值里没有方向时用它当种子（不覆盖用户改过的）。
    const seed = Number(def?.direction);
    if ((MINDMAP_DIRECTIONS as readonly number[]).includes(seed) && raw && typeof raw === 'object' && (raw as { direction?: unknown }).direction === undefined) {
      doc.direction = seed as MindMapDirection;
    }
    if (!mindMapHasContent(doc)) return null;
    return doc;
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try {
      const doc = parseMindMap(value);
      if (!mindMapHasContent(doc)) return null;
      return formatMindMap(doc);
    } catch {
      return null;
    }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};
