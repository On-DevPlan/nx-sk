// 系统内置「长键值对」区域（`field_data_long`）的定位与共用小工具（零依赖，前后端共用）。
//
// 一条 long-data 记录 = 一个长值（value）+ 该类型自己的附加元信息（ext JSON）；按
// field_data_id 归组（一个字段值可以引用多条，如 html-hub 一张入口卡片一条）。它像附件库一样
// 是程序内部的实体，字段 JSON 里只存定位符 `long-data:<id>`；不做版本管理，需要历史的
// 字段自己管（如 html-hub 的 style.history）。

export const LONG_DATA_LOCATOR_PREFIX = 'long-data:';

const LONG_DATA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;

export function isValidLongDataId(id: unknown): id is string {
  return typeof id === 'string' && LONG_DATA_ID_RE.test(id);
}

export function formatLongDataRef(id: string): string {
  if (!isValidLongDataId(id)) throw new Error(`long-data id 非法：${JSON.stringify(id)}`);
  return `${LONG_DATA_LOCATOR_PREFIX}${id}`;
}

/**
 * 把任意定位写法收成 long-data id：
 *   · `long-data:<id>`（冒号后可有空白）
 *   · `nx-sk://long-data/<id>`（与其它内部 locator 同风格）
 *   · 裸 id（`ld_...`，便于内部代码直接传记录 id）
 * 非法 / 未知前缀返回 null（不抛）。
 */
export function parseLongDataRef(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s) return null;
  if (s.startsWith('nx-sk://long-data/')) s = s.slice('nx-sk://long-data/'.length);
  else if (s.startsWith(LONG_DATA_LOCATOR_PREFIX)) s = s.slice(LONG_DATA_LOCATOR_PREFIX.length).trim();
  return isValidLongDataId(s) ? s : null;
}

export function isLongDataRef(raw: unknown): boolean {
  return parseLongDataRef(raw) !== null;
}

/** 规范化定位符（存进字段值里的一律是 `long-data:<id>`）；非法返回 null。 */
export function normalizeLongDataRef(raw: unknown): string | null {
  const id = parseLongDataRef(raw);
  return id ? formatLongDataRef(id) : null;
}

/** ext 必须是普通对象；脏值收成 {}。 */
export function normalizeLongDataExt(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, unknown>) };
}
