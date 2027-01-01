// 条目动作清单：页面工具栏的条目「更多」与右栏「更多」共用同一份（任务 #151 起从条目头收进工具栏）。
//
// 为什么抽出来：任务 #94 把「更多」也放进了右栏，若两处各写一份，加一个动作就会
// 只加在一边（用户在不同位置看到的菜单不一样）。这里只描述**有哪些动作**，
// 回调由调用方给——菜单不知道草稿、保存、导航怎么实现。
//
// 任务 #88：呈现方式的入口与右栏那颗**分段控件**对齐——三段各一条，
// 语义统一成「切到哪一段」（不再是「切回块视图」那种反向 toggle），
// 当前所在的那一段标成「（当前）」并禁用，避免留一条点了没反应的死路。
import type { MoreMenuEntry } from '../../components/menu/index.tsx';
import { VIEW_MODE_SEGMENTS } from './useEntryViewMode.ts';
import type { EntryViewMode } from './useEntryViewMode.ts';

export interface EntryMenuHandlers {
  onCopyRef: () => void;
  onOpenHistory: () => void;
  /** 切到指定呈现方式（卡片 / 文档 / 画布）。 */
  onSetViewMode: (mode: EntryViewMode) => void;
  onCloneEntry: () => void;
  onRemoveEntry: () => void;
  /** 任务 #150：打开「已移除字段」恢复弹窗（主页面不再常驻管理条）。 */
  onOpenDetached?: () => void;
}

/** 三段各自的图标：卡片=网格、文档=正文、画布=布局（同一功能不出现第二颗图标）。 */
const VIEW_ICONS: Record<EntryViewMode, 'grid' | 'type-text' | 'layout'> = {
  card: 'grid',
  doc: 'type-text',
  canvas: 'layout',
};

export function entryMenuItems(
  { onCopyRef, onOpenHistory, onSetViewMode, onCloneEntry, onRemoveEntry, onOpenDetached }: EntryMenuHandlers,
  opts: { viewMode: EntryViewMode; detachedCount?: number },
): MoreMenuEntry[] {
  return [
    { key: 'copy', icon: 'copy', label: '复制条目定位', keywords: 'copy locator cli', onClick: onCopyRef },
    { key: 'history', icon: 'history', label: '变化历史', keywords: 'history timeline', onClick: onOpenHistory },
    // 呈现方式：三段各一条，与右栏的分段控件同一份语义。
    ...VIEW_MODE_SEGMENTS.map((s) => ({
      key: `view-${s.mode}`,
      icon: VIEW_ICONS[s.mode],
      label: s.mode === opts.viewMode ? `${s.label}视图（当前）` : `切换为${s.label}视图`,
      keywords: `${s.mode} view mode ${s.hint}`,
      disabled: s.mode === opts.viewMode,
      onClick: () => onSetViewMode(s.mode),
    })),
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
