// hub 字段（svg-hub / html-hub）的前端读取：文件链接模式的源码按链接从服务端读盘。
import { api } from './client.ts';

/** 面板里按演示 / 风格缓存的链接源码键（`demo::style`）。 */
export function hubStyleKey(demo: string, style: string): string {
  return `${demo}::${style}`;
}

/** 取文件链接风格的实际源码（走 html-hub / svg-hub 的同一条 get action；内联风格也能用）。 */
export async function fetchHubStyleSlots(
  kind: 'html-hub' | 'svg-hub',
  entryId: string,
  fieldKey: string,
  demo: string,
  style: string,
): Promise<Record<string, string>> {
  const qs = new URLSearchParams({ entry: entryId, field: fieldKey, demo, style }).toString();
  const d = await api<{ slots?: Record<string, string> }>(`/api/${kind}/demo?${qs}`);
  return d.slots || {};
}
