// 原始资料袋的纯形状判定（shared，零依赖）：core normalize 与 source manifest 的 detector 共用。
//
// 任务 #192：source 只有两种区块——任务（task）与附件（file）。
// 老数据里的 text / url 仍然要能被认出来（否则旧袋会被推断成别的字段类型），
// 但它们在 normalize 时会被归一并写回成 task。
export const SOURCE_KINDS = ['task', 'file'];

/** 仅用于读兼容的旧 kind：normalize 会把它们归一成 task（text / url 不再是可写的类型）。 */
export const LEGACY_SOURCE_KINDS = ['text', 'url'];

export function isSourceItem(x: unknown): boolean {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const kind = (x as { kind?: string }).kind;
  return SOURCE_KINDS.includes(kind as string) || LEGACY_SOURCE_KINDS.includes(kind as string);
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
