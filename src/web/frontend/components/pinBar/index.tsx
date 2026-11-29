// 默认条目「置顶条」（任务 #70）：把默认条目与其子条目 pin 到内容区头部。
//
// 为什么放内容区顶部而不是侧栏：侧栏已经承载目录树与拖拽，再叠一层「工作区」会挤；
// 内容区头部是视线起点——打开面板第一眼就能看到「现在操作的是哪一支」，点标题直接定位，
// 右侧「取消置顶」一键解除（写回 settings.defaultEntry = ''）。
//
// 数据来自 /api/status（与 CLI 同一份上下文）：条目清单已经按 entryScopeLimit 截断，
// 置顶条只展示这一份，不自己再算一遍范围——否则面板与 CLI 会各说各话。
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore, REFRESH_EVENT } from '../../store.tsx';

interface PinEntry {
  id: string;
  title: string;
  desc: string;
  template: string;
  templateTitle: string;
  depth: number;
  childCount: number;
  isDefault: boolean;
}

interface PinStatus {
  defaultEntry: PinEntry | null;
  entries: PinEntry[];
  scope: { limit: number; count: number; total: number; truncated: boolean };
}

export default function PinBar({ onOpen }: { onOpen: (templateId: string, entryId: string) => void }) {
  const { boot, reload, toast } = useStore();
  const defaultRef = String((boot?.settings as { defaultEntry?: unknown } | undefined)?.defaultEntry ?? '').trim();
  const [data, setData] = useState<PinStatus | null>(null);

  const load = useCallback(async () => {
    if (!defaultRef) {
      setData(null);
      return;
    }
    try {
      setData(await api<PinStatus>('/api/status'));
    } catch {
      setData(null);
    }
  }, [defaultRef]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onRefresh = () => { void load(); };
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, [load]);

  if (!defaultRef || !data?.defaultEntry) return null;

  const unpin = async () => {
    await api('/api/settings', { method: 'PATCH', body: { set: { defaultEntry: '' } } });
    toast('已取消默认条目（置顶已解除）');
    await reload();
  };

  return (
    <div className="pinbar" role="region" aria-label="默认条目">
      <span className="pinbar-label" title="默认条目：CLI / 面板省略条目定位时作用在它上面">默认条目</span>
      <div className="pinbar-chips">
        {data.entries.map((e) => (
          <button
            key={e.id}
            type="button"
            className={`pinbar-chip${e.isDefault ? ' is-default' : ''}`}
            style={{ marginLeft: e.depth ? Math.min(e.depth, 3) * 12 : 0 }}
            title={`${e.title}（${e.id}）· ${e.templateTitle}${e.desc ? `\n${e.desc}` : '\n（未写说明）'}\n点击定位到这条`}
            onClick={() => onOpen(e.template, e.id)}
          >
            {e.isDefault ? <span className="pinbar-default-tag">默认</span> : null}
            {e.title}
            {e.childCount ? <span className="pinbar-count">{e.childCount}</span> : null}
          </button>
        ))}
        {data.scope.truncated ? (
          <span className="pinbar-more" title="范围超出上下文上限：先缩小范围再操作，别凭标题猜">
            还有 {data.scope.total - data.scope.count} 条未置顶
          </span>
        ) : null}
      </div>
      <span className="right rowgap">
        <span className="hint" title="置顶范围 = 默认条目 + 子条目，上限由设置 entryScopeLimit 控制">
          {data.scope.count}/{data.scope.total} 条 · 上限 {data.scope.limit}
        </span>
        <button type="button" className="btn small ghost" onClick={() => void unpin()} title="清空默认条目（取消置顶）">取消置顶</button>
      </span>
    </div>
  );
}
