// 字段 manifest 用的**无状态探测小零件**（shared，零依赖）。
//
// 每个字段类型的 manifest.ts 自己声明 `detect(raw)`；本文件只放多个 detector 共用的
// 纯函数（JSON 字符串拆包、附件 id 形态、布尔词表），不持有任何类型清单。
export const BOOL_TRUE = ['是', 'true', '1', 'yes', 'y'];
export const BOOL_FALSE = ['否', 'false', '0', 'no', 'n'];

export type JsonObject = Record<string, unknown>;

export function isPlainRow(x: unknown): x is JsonObject {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/** 把「可能是 JSON 字符串的对象值」拆成对象；不是对象 / 解析失败返回 null。 */
export function jsonObject(raw: unknown): JsonObject | null {
  let v = raw;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s.startsWith('{')) return null;
    try { v = JSON.parse(s); } catch { return null; }
  }
  return isPlainRow(v) ? v : null;
}

/** 值像不像附件 id（`f_xxxx`）。 */
export function isFileId(x: unknown): boolean {
  return typeof x === 'string' && /^f_[0-9a-z]+$/i.test(x.trim());
}

/** 字符串是否像逗号分隔的附件 id 列表。 */
export function isFileIdList(x: unknown): boolean {
  if (typeof x !== 'string') return false;
  const parts = x.split(/[,，、;；]+/).map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 && parts.every(isFileId);
}