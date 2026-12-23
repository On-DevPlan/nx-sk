// 条目动作清单：页面工具栏的条目「更多」与右栏「更多」共用同一份（任务 #151 起从条目头收进工具栏）。
//
// 为什么抽出来：任务 #94 把「更多」也放进了右栏，若两处各写一份，加一个动作就会
// 只加在一边（用户在不同位置看到的菜单不一样）。这里只描述**有哪些动作**，
// 回调由调用方给——菜单不知道草稿、保存、导航怎么实现。
import type { MoreMenuEntry } from '../../components/menu/index.tsx';

export interface EntryMenuHandlers {
  onCopyRef: () => void;
  onToggleDefault: () => void;
  onOpenHistory: () => void;
  onSetViewMode: () => void;
  onCloneEntry: () => void;
  onRemoveEntry: () => void;
  /** 任务 #150：打开「已移除字段」恢复弹窗（主页面不再常驻管理条）。 */
  onOpenDetached?: () => void;
}

export function entryMenuItems(
  { onCopyRef, onToggleDefault, onOpenHistory, onSetViewMode, onCloneEntry, onRemoveEntry, onOpenDetached }: EntryMenuHandlers,
  opts: { viewMode: 'card' | 'doc'; isDefaultEntry: boolean; detachedCount?: number },
): MoreMenuEntry[] {
  return [
    { key: 'copy', icon: 'copy', label: '复制条目定位', keywords: 'copy locator cli', onClick: onCopyRef },
    {
      key: 'default',
      icon: 'pin',
      label: opts.isDefaultEntry ? '取消置顶（清除默认条目）' : '置顶（设为默认条目）',
      keywords: 'default pin 顶置 置顶',
      onClick: onToggleDefault,
    },
    { key: 'history', icon: 'history', label: '变化历史', keywords: 'history timeline', onClick: onOpenHistory },
    {
      key: 'mode',
      icon: opts.viewMode === 'doc' ? 'pane-side' : 'pane-full',
      label: opts.viewMode === 'doc' ? '切换为卡片视图' : '切换为文档视图',
      keywords: 'card doc view mode',
      onClick: onSetViewMode,
    },
    ...(opts.detachedCount && onOpenDetached
      ? [{
          key: 'detached',
          icon: 'undo' as const,
          label: `恢复已移除字段（${opts.detachedCount}）`,
          keywords: 'restore detached removed field',
          onClick: onOpenDetached,
        }]
      : []),
    { key: 'clone', icon: 'copy', label: '复制为新条目（只抄结构）', keywords: 'clone duplicate', onClick: onCloneEntry },
    'divider',
    { key: 'remove', icon: 'x', label: '删除条目', keywords: 'delete remove', danger: true, onClick: onRemoveEntry },
  ];
}
