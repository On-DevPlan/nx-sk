// 用户评审 N01 / N02 / N05：条目页的 48px sticky 条目头。
//
// 从 entries/index.tsx 拆出来（页面原本 800+ 行触发 line-budget 硬线）：
//   · 左：面包屑（条目 › 祖先条目 › … › 当前条目），祖先可点切过去；
//   · 右：完整度胶囊（可点开看缺哪些字段）+ 大纲 / 打码（带开关状态）+ 更多菜单。
// 动作清单与右栏共用一份（entryMenu.ts），这里只负责摆位置和状态显示。
import { Fragment, useEffect, useMemo, useState } from 'react';
import { EyeInvisibleOutlined, EyeOutlined, MenuOutlined } from '@ant-design/icons';
import { useStore } from '../../store.tsx';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { ENTRY_VIEW_ID, entryHash } from '../../util/entryRef.ts';
import { requestNavigate } from '../../util/navigateGuard.ts';
import { MoreMenu } from '../../components/menu/index.tsx';
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import CompletenessPill from './CompletenessPill.tsx';

export default function EntryStickyHead({
  entryId,
  title,
  current,
  railCollapsed,
  mask,
  entryMenu,
  onJump,
  onToggleRail,
  onToggleMask,
}: {
  entryId: string;
  title: string;
  current: SerializedEntry | null;
  railCollapsed: boolean;
  mask: boolean;
  entryMenu: MoreMenuEntry[];
  onJump: (key: string) => void;
  onToggleRail: () => void;
  onToggleMask: () => void;
}) {
  const { boot, patchUi } = useStore();
  // 吸顶后加一层浅投影（滚回顶部恢复平铺）。
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('main.body');
    if (!scroller) return undefined;
    const sync = () => setStuck(scroller.scrollTop > 8);
    sync();
    scroller.addEventListener('scroll', sync, { passive: true });
    return () => scroller.removeEventListener('scroll', sync);
  }, []);

  // 左侧面包屑 = 祖先条目链（从 bootstrap.tree 往上走）。
  const ancestors = useMemo<Array<{ id: string; title: string }>>(() => {
    if (!entryId) return [];
    const byId = new Map((boot?.tree || []).map((n) => [n.id, n]));
    const out: Array<{ id: string; title: string }> = [];
    const seen = new Set<string>();
    let cur = byId.get(entryId);
    cur = cur?.parent ? byId.get(cur.parent) : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.unshift({ id: cur.id, title: cur.title || '（无标题）' });
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return out;
  }, [boot, entryId]);

  const openAncestor = (id: string) => {
    if (!id || id === entryId) return;
    requestNavigate(() => {
      patchUi({ view: ENTRY_VIEW_ID, entry: id, focus: '' });
      window.location.hash = entryHash(id);
    });
  };

  return (
    <div className={`entry-sticky-head${stuck ? ' is-stuck' : ''}`}>
      <nav className="esh-crumbs" aria-label="条目路径">
        <span className="esh-crumb-root">条目</span>
        {ancestors.map((a) => (
          <Fragment key={a.id}>
            <span className="esh-sep" aria-hidden>›</span>
            <a
              className="esh-crumb-anc nowrap"
              href={entryHash(a.id)}
              title={a.title}
              onClick={(e) => { e.preventDefault(); openAncestor(a.id); }}
            >{a.title}</a>
          </Fragment>
        ))}
        <span className="esh-sep" aria-hidden>›</span>
        <strong className="esh-title nowrap" title={title || '（无标题条目）'}>
          {title || '（无标题条目）'}
        </strong>
      </nav>
      <span className="grow" />
      {current ? <CompletenessPill current={current} onJump={onJump} /> : null}
      <button
        type="button"
        className={`btn small ghost esh-act rail-toggle-btn${railCollapsed ? '' : ' on'}`}
        onClick={onToggleRail}
        title={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
        aria-label={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
        aria-pressed={!railCollapsed}
      >
        <MenuOutlined />
        <span>大纲</span>
        <span className="esh-act-state">{railCollapsed ? '关' : '开'}</span>
      </button>
      <button
        type="button"
        className={`btn small ghost esh-act${mask ? ' on' : ''}`}
        onClick={onToggleMask}
        title={mask ? '取消打码显示' : '打码显示（投屏/截图时用）'}
        aria-label={mask ? '取消打码显示' : '打码显示'}
        aria-pressed={mask}
      >
        {mask ? <EyeInvisibleOutlined /> : <EyeOutlined />}
        <span>打码</span>
        <span className="esh-act-state">{mask ? '开' : '关'}</span>
      </button>
      <MoreMenu
        label="更多条目操作"
        searchable
        searchPlaceholder="搜索操作…"
        items={entryMenu}
        text="更多"
      />
    </div>
  );
}