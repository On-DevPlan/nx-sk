// 字段级「长数据」桥接（v17）：给 writeStore / 字段历史用的 html-hub 分片助手。
//
// 把「完整文档」压成字段 JSON 里的 lite 值（元数据 + long-data 链接，长内容写进
// field_data_long），或把 lite 值重新水合成完整文档（给字段历史快照 / 恢复用）。
// 字段历史（field_history）是版本管理所在：它存完整快照；long-data 自身不做版本。
import type { Conn } from './db/driver.ts';
import { compactHtmlHubValue, hydrateHtmlHubDoc } from './hub-long.ts';

/** 这个字段类型的长内容是否走 field_data_long 分片（目前只有 html-hub）。 */
export function hubKindOfField(type: unknown): boolean {
  return String(type) === 'html-hub';
}

/**
 * 把一份完整 / lite 的 hub 值落成 lite JSON 文本（同时把长内容写进 field_data_long）。
 * 返回写进 field_data.value 的 JSON 字符串。
 */
export function splitHubStoredValue(conn: Conn, opts: {
  value: unknown;
  entryId: string;
  fieldKey: string;
  fieldDataId?: string;
  at?: string;
}): string {
  const out = compactHtmlHubValue(conn, opts);
  return typeof out === 'string' ? out : JSON.stringify(out);
}

/**
 * 由当前（lite 或完整）hub 值生成**完整水合快照** JSON 文本，写进 field_history.value。
 * 恢复历史版本时再 split 回 lite + 长行，所以长内容的历史版本不会丢。
 */
export function fullHubHistoryValue(conn: Conn, value: unknown): string | null {
  try {
    let raw = value;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!text) return null;
      raw = JSON.parse(text);
    }
    return JSON.stringify(hydrateHtmlHubDoc(raw, conn));
  } catch {
    return null;
  }
}
