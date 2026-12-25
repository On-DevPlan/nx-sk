// 原始资料袋的纯形状判定（shared，零依赖）：core normalize 与 source manifest 的 detector 共用。
export const SOURCE_KINDS = ['text', 'file', 'url'];

export function isSourceItem(x: unknown): boolean {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  return SOURCE_KINDS.includes((x as { kind?: string }).kind as string);
}

/** 这段数组像不像一袋 source（用于「没登记过的键自动推断类型」）。 */
export function looksLikeSourceList(list: unknown): boolean {
  if (!Array.isArray(list) || !list.length) return false;
  if (!list.every(isSourceItem)) return false;
  // 光有 kind 不够（entrylist 的列也可能叫 kind）——还得带内容字段之一
  return list.some((x) => {
    const o = x as { text?: unknown; fileId?: unknown; url?: unknown };
    return Boolean(o.text || o.fileId || o.url);
  });
}