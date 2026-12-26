// 侧栏菜单清单（任务 #175 从 index.tsx 拆出，行数预算）：
// 条目行右键 / 行尾 ⋯ 共用 buildNodeMenu，底部工具页右键走 buildViewMenu。
// 动作只在这里加，别在 JSX 里另写一份。
import type { MenuProps } from 'antd';
import type { TreeNode } from '../../../../shared/tree.ts';
import { copyText, entryHash, entryRefText } from '../../util/entryRef.ts';

export interface NodeMenuCtx {
  onOpenEntry: (entryId: string) => void;
  onAddEntry: (parent: string | null) => void;
  toast: (msg: string, kind?: 'ok' | 'bad') => void;
  toggleExpand: (key: string) => void;
  defaultEntryId: string;
  toggleDefault: (id: string) => Promise<void | undefined>;
  onRemoveEntry: (id: string, title: string) => void | Promise<void>;
}

export interface ViewMenuTarget {
  id: string;
  title: string;
}

const fullUrl = (hash: string) => `${window.location.origin}${window.location.pathname}${hash}`;

export function buildNodeMenu(n: TreeNode, ctx: NodeMenuCtx): MenuProps['items'] {
  const {
    onOpenEntry, onAddEntry, toast, toggleExpand, defaultEntryId, toggleDefault, onRemoveEntry,
  } = ctx;
  return [
    { key: 'open', label: '打开条目', onClick: () => onOpenEntry(n.id) },
    { key: 'tab', label: '新标签页打开', onClick: () => window.open(entryHash(n.id), '_blank') },
    {
      key: 'copy',
      label: '复制条目链接',
      onClick: async () => {
        await copyText(fullUrl(entryHash(n.id)));
        toast(`已复制条目链接：${n.title}`);
      },
    },
    {
      key: 'cli',
      label: '复制条目定位（CLI）',
      onClick: async () => {
        await copyText(entryRefText({ id: n.id, title: n.title }));
        toast(`已复制：${n.title}`);
      },
    },
    {
      key: 'default',
      label: defaultEntryId === n.id ? '取消置顶（清除默认条目）' : '置顶（设为默认条目）',
      onClick: () => { void toggleDefault(n.id); },
    },
    {
      key: 'child',
      label: '在此新建子条目（默认空白）',
      onClick: () => onAddEntry(n.id),
    },
    ...(n.hasChildren ? [{
      key: 'toggle',
      label: '展开 / 折叠',
      onClick: () => toggleExpand(n.id),
    }] : []),
    { type: 'divider' as const },
    {
      key: 'remove',
      label: '删除条目',
      danger: true,
      onClick: () => { void onRemoveEntry(n.id, n.title || n.id); },
    },
  ];
}

export function buildViewMenu(
  t: ViewMenuTarget,
  onGo: (id: string) => void,
  toast: (msg: string, kind?: 'ok' | 'bad') => void,
): MenuProps['items'] {
  return [
    { key: 'open', label: '打开', onClick: () => onGo(t.id) },
    { key: 'tab', label: '新标签页打开', onClick: () => window.open(`#/${encodeURIComponent(t.id)}`, '_blank') },
    {
      key: 'copy',
      label: '复制页面链接',
      onClick: async () => {
        await copyText(fullUrl(`#/${encodeURIComponent(t.id)}`));
        toast(`已复制页面链接：${t.title}`);
      },
    },
  ];
}
