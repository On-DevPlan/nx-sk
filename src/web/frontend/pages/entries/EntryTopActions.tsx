// 条目页的顶栏动作组（任务 #71）：完整度胶囊 + 大纲 / 打码 / 更多三颗图标钮。
//
// 原来这组控件住在条目页自己的 sticky 条目头（48px 一行）里，和左侧的
// 「条目 · N 条」统计同一行。主人批注两件事：① 整组**上移一行**到 App 顶栏
// （与「刷新数据」同行）；② 左边那条「条目 · N 条」统计**删掉**。
// 于是条目页不再有第二条头部行——主区只剩顶栏一行。
//
// 状态仍然在条目页（完整度要当前条目、右栏大纲折叠是视图偏好、打码是全局 ui 状态、
// 更多菜单是条目动作清单），DOM 位置归 App 顶栏：用顶栏插槽 + portal 搬过去，
// 不必把半个页面状态提到 App（插槽见 util/topbarSlot.ts）。
//
// 任务 #79（第 7 轮，主人指令「方案c实施」= 第 6 轮原型 C「全无框」）：这一排的
// 框彻底清零——三颗图标钮裸化（无边框、透明底），开关态只用 accent 字色，
// 完整度左边加一根 34px 迷你进度条，信息与动作之间加一根 1px 弱竖线分组。
// 形态全部写在 styles.css 的 `.app .crumbs .topbar-act` 里，这里只挂类名。
import { createPortal } from 'react-dom';
import { EyeInvisibleOutlined, EyeOutlined, MenuOutlined } from '@ant-design/icons';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { MoreMenu } from '../../components/menu/index.tsx';
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import CompletenessPill from './CompletenessPill.tsx';
import { useTopbarSlot } from '../../util/topbarSlot.ts';

export default function EntryTopActions({
  current,
  sidebarCollapsed,
  railCollapsed,
  railHidden,
  mask,
  entryMenu,
  onJump,
  onToggleRail,
  onToggleMask,
  onCreateEntry,
}: {
  current: SerializedEntry | null;
  /** 侧栏收起/隐藏时留一颗「新建条目」兜底（列表列删掉后不能丢新建入口）。 */
  sidebarCollapsed: boolean;
  railCollapsed: boolean;
  /**
   * 任务 #88：画布态下右栏整个不渲染（画布要占满内容区），
   * 这时那颗「大纲」开关点不动就是死控件——干脆不画。
   */
  railHidden?: boolean;
  mask: boolean;
  entryMenu: MoreMenuEntry[];
  onJump: (key: string) => void;
  onToggleRail: () => void;
  onToggleMask: () => void;
  onCreateEntry: () => void;
}) {
  const slot = useTopbarSlot();
  const group = (
    <div className="topbar-actions">
      {sidebarCollapsed ? (
        <button type="button" className="btn small" onClick={onCreateEntry}>新建条目</button>
      ) : null}
      {current ? <CompletenessPill current={current} onJump={onJump} /> : null}
      {/* 任务 #79（第 7 轮，落地第 6 轮原型 C「全无框」）：完整度是**信息**、
          后面三颗是**动作**，中间用一根 1px 弱竖线分组（不是控件框）。 */}
      <span className="act-sep" aria-hidden="true" />
      {railHidden ? null : (
        <button
          type="button"
          className={`btn small ghost icon-btn topbar-act rail-toggle-btn${railCollapsed ? '' : ' on'}`}
          onClick={onToggleRail}
          title={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
          aria-label={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
          aria-pressed={!railCollapsed}
        >
          <MenuOutlined />
        </button>
      )}
      <button
        type="button"
        className={`btn small ghost icon-btn topbar-act${mask ? ' on' : ''}`}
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
        buttonClass="topbar-act"
      />
    </div>
  );
  // 插槽还没挂上（首帧）时先不渲染：动作组只有落在顶栏那一行才对。
  if (!slot) return null;
  return createPortal(group, slot);
}
