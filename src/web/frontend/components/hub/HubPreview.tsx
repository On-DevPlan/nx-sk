// hub 预览帧：把槽位源码拼成文档塞进隔离 iframe（沙箱只放行脚本，拿不到宿主）。
//
// 与 nx-ft 的预览帧同一职责：手机 / 电脑视口切换 + 实时刷新。
// 画廊卡片用 interactive=false（sandbox 空 = 连脚本都不跑），避免一堆卡片同时执行代码。
import { hubPreviewDocument, type HubKind } from '../../../../shared/hub.ts';

export type HubViewport = 'mobile' | 'pc';

export function HubPreview({
  kind,
  slots,
  title,
  viewport = 'pc',
  interactive = true,
}: {
  kind: HubKind;
  slots: Record<string, string>;
  title?: string;
  viewport?: HubViewport;
  interactive?: boolean;
}) {
  return (
    <div className={`hub-preview hub-view-${viewport}${interactive ? '' : ' hub-preview-static'}`}>
      <iframe
        className="hub-preview-frame"
        title={title || '预览'}
        sandbox={interactive ? 'allow-scripts' : ''}
        referrerPolicy="no-referrer"
        srcDoc={hubPreviewDocument(kind, slots)}
      />
    </div>
  );
}
