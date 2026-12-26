// hub 字段（svg-hub / html-hub）的前端读取。
//
// v17 起 html-hub 的字段 JSON 只存元数据与风格长数据链接（data: long-data:<id>）：
// 打开 Peek / 点击某一套风格时才按需取它的内容（slots + 编辑历史快照），不在条目列表里回填。
import { api } from './client.ts';
import type { HubHistoryEntry } from '../../../shared/fields/types.ts';
import type { HubStyleLink } from '../../../shared/hub-link.ts';

/** 面板里按演示 / 风格缓存的键（`demo::style`）。 */
export function hubStyleKey(demo: string, style: string): string {
  return `${demo}::${style}`;
}

export interface HubStyleDetail {
  slots: Record<string, string>;
  snapshots: HubHistoryEntry[];
  desc: string;
  link: HubStyleLink | null;
  mode: 'file' | 'inline';
}

/** 取某套风格的实际内容（slots + 历史快照；文件链接模式的 slots 已由服务端按链接读盘）。 */
export async function fetchHubStyleDetail(
  kind: 'html-hub' | 'svg-hub',
  entryId: string,
  fieldKey: string,
  demo: string,
  style: string,
): Promise<HubStyleDetail> {
  const qs = new URLSearchParams({ entry: entryId, field: fieldKey, demo, style }).toString();
  const d = await api<{
    slots?: Record<string, string>;
    snapshots?: HubHistoryEntry[];
    desc?: string;
    link?: HubStyleLink | null;
    mode?: 'file' | 'inline';
  }>(`/api/${kind}/demo?${qs}`);
  return {
    slots: d.slots || {},
    snapshots: Array.isArray(d.snapshots) ? d.snapshots : [],
    desc: d.desc || '',
    link: d.link || null,
    mode: d.mode === 'file' ? 'file' : 'inline',
  };
}

/** 兼容旧调用：只要 slots 时用这个包装。 */
export async function fetchHubStyleSlots(
  kind: 'html-hub' | 'svg-hub',
  entryId: string,
  fieldKey: string,
  demo: string,
  style: string,
): Promise<Record<string, string>> {
  return (await fetchHubStyleDetail(kind, entryId, fieldKey, demo, style)).slots;
}
