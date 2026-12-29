import { defineBehavior } from '../define.ts';
// 自己声明并注册 shared 规格：core 行为入口可被独立 import（不必先等 registry 发现）。
import '../../../shared/fields/quick/manifest.ts';
// quick（快速响应）字段：值是一份自描述 JSON（提示词模板 + 当前一轮 + 历史）。
//
// 后端只做「形状归一 + 读出去 + 摘要」；流式请求在 quick 模块的 action 里，
// 工作台 UI 在 web。与 grill / artifact 同一条纪律：结构化内容存 JSON，
// 字段定义不复制一份值结构。
import { badInput } from '../../errors.ts';
import { isCipherBlob } from '../../crypto.ts';
import { displaySensitive } from '../../sensitive.ts';
import {
  QUICK_MAX_PROMPT, formatQuick, parseQuick, quickHasContent,
} from '../../../shared/fields/quick/index.ts';
import type { FieldBehavior, QuickDoc } from '../../../shared/fields/types.ts';
import { identityRemap, isSensitiveDef, noRefs, noSubFields } from '../common.ts';

function parseForRead(raw: unknown, opts: { mask?: boolean; decrypt?: (blob: unknown) => string }): QuickDoc | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (isCipherBlob(value)) {
    const plain = displaySensitive(value, opts);
    if (plain === null) return null;
    value = plain;
  }
  return parseQuick(value);
}

const defined = defineBehavior('quick', {

  
  cell: false,
  // 提示词模板、历史都在**值**里；字段定义只有一个可选的种子 `prompt`。
  normalizeDef(_raw, def) {
    if (!def || typeof def !== 'object') return;
    if (typeof def.prompt !== 'string') { delete def.prompt; return; }
    const prompt = def.prompt.slice(0, QUICK_MAX_PROMPT);
    if (prompt.trim()) def.prompt = prompt;
    else delete def.prompt;
  },
  coerce(def, raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    try {
      const doc = parseQuick(raw);
      if (!quickHasContent(doc)) return null;
      // 新建的字段可能带一个默认提示词：值里没写模板时用它当种子，
      // 但只在**值本身也没有模板**时补，不覆盖用户改过的模板。
      const seed = typeof def?.prompt === 'string' ? def.prompt : '';
      if (seed && !doc.prompt.trim()) doc.prompt = seed.slice(0, QUICK_MAX_PROMPT);
      return doc;
    } catch (e) {
      throw badInput(`字段「${def.label}」的快速响应值有问题：${(e as Error).message}`);
    }
  },
  reveal: (_def, raw, opts) => parseForRead(raw, opts),
  refs: noRefs,
  remap: identityRemap,
  format: (_def, value) => {
    if (!value || typeof value !== 'object') return null;
    try { return formatQuick(parseQuick(value)); } catch { return null; }
  },
  sensitive: isSensitiveDef,
  subFields: noSubFields,
  seal: null,
});

export const behavior: FieldBehavior = defined.behavior;
export const seal = defined.seal;

/** 列表摘要用的一行：提示词 + 历史条数。 */
export function quickBrief(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  try {
    const doc = parseQuick(value);
    return `${doc.turns.length} 条历史`;
  } catch {
    return null;
  }
}
