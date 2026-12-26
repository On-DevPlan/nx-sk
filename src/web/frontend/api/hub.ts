// hub 字段（svg-hub / html-hub）的前端读取。
//
// v17 起 html-hub 的字段 JSON 只存卡片 / 风格元数据 + 演示级 long-data 链接（demo.data）：
// 一张入口卡片（一个演示）对应一条 long-data，装着该演示下全部风格的内容（slots + 编辑历史快照）。
// 打开 Peek / 画廊只读元数据；点开某张卡片时才按需取它的整张内容，不在条目列表里回填。
import { api } from './client.ts';
import type { HubHistoryEntry } from '../../../shared/fields/types.ts';
import type { HubStyleLink } from '../../../shared/hub-link.ts';

export interface HubStyleDetail {
  name: string;
  slots: Record<string, string>;
  snapshots: HubHistoryEntry[];
  desc: string;
  link: HubStyleLink | null;
  mode: 'file' | 'inline';
}

/** 一张入口卡片（一个演示）的完整内容：它下面全部风格的源码与历史快照。 */
export interface HubDemoDetail {
  demo: string;
  /** 按风格名索引（风格名是卡片内的定位键）。 */
  styles: Record<string, HubStyleDetail>;
}

/** 取某张入口卡片的整张内容（该演示下全部风格；文件链接模式的 slots 已由服务端按链接读盘）。 */
export async function fetchHubDemoDetail(
  kind: 'html-hub' | 'svg-hub',
  entryId: string,
  fieldKey: string,
  demo: string,
): Promise<HubDemoDetail> {
  const qs = new URLSearchParams({
    entry: entryId, field: fieldKey, demo, 'all-styles': '1',
  }).toString();
  const d = await api<{
    styles?: Array<{
      name?: string;
      slots?: Record<string, string>;
      snapshots?: HubHistoryEntry[];
      desc?: string;
      link?: HubStyleLink | null;
      mode?: 'file' | 'inline';
    }>;
  }>(`/api/${kind}/demo?${qs}`);
  const styles: Record<string, HubStyleDetail> = {};
  for (const item of Array.isArray(d.styles) ? d.styles : []) {
    const name = String(item?.name ?? '').trim();
    if (!name) continue;
    styles[name] = {
      name,
      slots: item.slots || {},
      snapshots: Array.isArray(item.snapshots) ? item.snapshots : [],
      desc: item.desc || '',
      link: item.link || null,
      mode: item.mode === 'file' ? 'file' : 'inline',
    };
  }
  return { demo, styles };
}
