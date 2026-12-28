// 用户评审 N01 / N05 + 任务 #191：条目页唯一的 48px sticky 条目头。
//
// 任务 #191 收口：页面顶部原来叠了三层「我是谁」——
//   · App 顶栏面包屑（.crumbs，不随正文滚动）：祖先路径 + 当前条目名；
//   · 视图工具栏（.toolbar）：「条目 · N 条」；
//   · 本组件：又画一遍「条目 › 祖先 › 当前」面包屑。
// 现在只留一行：路径交给 App 顶栏，统计 + 侧栏收起时的「新建条目」兜底放在这里左侧，
// 右侧是完整度胶囊与三颗图标动作（大纲 / 打码 / 更多）。按钮全部保留原 aria-label，
// 视觉上退成图标（状态由 aria-pressed + 高亮底表达），不再铺「开 / 关」小字。
import { useEffect, useState } from 'react';
import { EyeInvisibleOutlined, EyeOutlined, MenuOutlined } from '@ant-design/icons';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { MoreMenu } from '../../components/menu/index.tsx';
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import CompletenessPill from './CompletenessPill.tsx';

export default function EntryStickyHead({
  current,
  totalCount,
  sidebarCollapsed,
  railCollapsed,
  mask,
  entryMenu,
  onJump,
  onToggleRail,
  onToggleMask,
  onCreateEntry,
}: {
  current: SerializedEntry | null;
  /** 条目总数（原来在 .toolbar 的「条目 · N 条」统计，随工具栏收口搬进这里）。 */
  totalCount: number;
  /** 侧栏收起/隐藏时留一颗「新建条目」兜底（列表列删掉后不能丢新建入口）。 */
  sidebarCollapsed: boolean;
  railCollapsed: boolean;
  mask: boolean;
  entryMenu: MoreMenuEntry[];
  onJump: (key: string) => void;
  onToggleRail: () => void;
  onToggleMask: () => void;
  onCreateEntry: () => void;
}) {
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

  return (
    <div className={`entry-sticky-head${stuck ? ' is-stuck' : ''}`}>
      <div className="esh-view">
        <strong className="esh-view-name">条目</strong>
        <span className="esh-count">{totalCount} 条</span>
      </div>
      <span className="grow" />
      {sidebarCollapsed ? (
        <button type="button" className="btn small" onClick={onCreateEntry}>新建条目</button>
      ) : null}
      {current ? <CompletenessPill current={current} onJump={onJump} /> : null}
      <button
        type="button"
        className={`btn small ghost icon-btn esh-act rail-toggle-btn${railCollapsed ? '' : ' on'}`}
        onClick={onToggleRail}
        title={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
        aria-label={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
        aria-pressed={!railCollapsed}
      >
        <MenuOutlined />
      </button>
      <button
        type="button"
        className={`btn small ghost icon-btn esh-act${mask ? ' on' : ''}`}
        onClick={onToggleMask}
        title={mask ? '取消打码显示' : '打码显示（投屏/截图时用）'}
        aria-label={mask ? '取消打码显示' : '打码显示'}
        aria-pressed={mask}
      >
        {mask ? <EyeInvisibleOutlined /> : <EyeOutlined />}
      </button>
      <MoreMenu
        label="更多条目操作"
        searchable
        searchPlaceholder="搜索操作…"
        items={entryMenu}
      />
    </div>
  );
}
