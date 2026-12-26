// 把按需取到的入口卡片详情（整张卡片：全部风格的 slots / 完整历史快照）合并进紧凑的 hub 文档。
//
// 紧凑文档里每个演示只有元数据 + 卡片级 data 链接；合并只发生在本地视图（Peek 点开某张卡片时），
// 不落盘的回填不会污染字段值；保存时服务端仍会把长内容收回 long-data。
import type { HubDoc, HubStyle } from '../../../../shared/fields/types.ts';
import type { HubDemoDetail, HubStyleDetail } from '../../api/hub.ts';

export function applyStyleDetail(style: HubStyle, detail: HubStyleDetail): HubStyle {
  const next: HubStyle = {
    ...style,
    slots: { ...style.slots, ...detail.slots },
    history: detail.snapshots.length ? detail.snapshots : style.history,
    historyCount: (detail.snapshots.length ? detail.snapshots.length : style.history.length) || style.historyCount || 0,
  };
  if (detail.desc) next.desc = detail.desc;
  if (detail.link) next.link = detail.link;
  return next;
}

export function mergeHubDetails(doc: HubDoc, details: Record<string, HubDemoDetail> | undefined): HubDoc {
  if (!details || !Object.keys(details).length) return doc;
  return {
    ...doc,
    demos: doc.demos.map((demo) => {
      const detail = details[demo.name];
      if (!detail) return demo;
      return {
        ...demo,
        styles: demo.styles.map((style) => {
          const styleDetail = detail.styles[style.name];
          return styleDetail ? applyStyleDetail(style, styleDetail) : style;
        }),
      };
    }),
  };
}
