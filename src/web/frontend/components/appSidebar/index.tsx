// 左侧导航树（0.43）：条目树，不再有模板容器层。
//
// 设计口径（Lion 式目录）：
//   - 左侧只有一个层级：条目。有子条目 → 文件夹图标 + 展开三角；没有 → 文档图标。
//   - 文件夹自身也是条目，点它就是打开它自己的内容，不是「只当容器」。
//   - 条目模板不出现在导航里；条目模板只决定条目初始字段，选中条目时由详情页自己显示。
//   - 树来自 bootstrap.tree（扁平节点按 parent/sort 深度优先），不再懒加载条目。
//
// 保留的基础设施：右键菜单、底部工具页、全局资源搜索。
//
// 三态侧栏（#33 落地，#34 对齐 nx-kv 手感，参考 nx-kv side-state/panel/width-drag）：
//   - expanded 展开（≥200 可拖）↔ collapsed 52px icon 轨 ↔ hidden 完全隐藏。
//   - 拖拽三段手感（nx-kv width-drag 口径）：下限吸附带锁死、实时切轨、
//     压过屏左 24px 直达隐藏；轨上右拖 120px 实时展开 + reopen 气泡。
//   - hidden 无按钮入口：屏幕左缘 10px 热区 hover 浮出圆角面板，移开 180ms 宽限后收起；
//     浮层头部只给「展开」一个动作（nx-kv：浮层里不摆一左一右两个箭头）。
//   - aside 常挂，轨与浮层与展开共用同一棵树 DOM（sameNode，切态只翻 display 不重挂）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, DragEvent as ReactDragEvent, Key, ReactNode } from 'react';
import { Dropdown, Tree, Input, Tooltip } from 'antd';
import type { MenuProps, TreeProps } from 'antd';
import {
  EyeInvisibleOutlined, FileTextOutlined, FolderOpenOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined,
  PaperClipOutlined, ProfileOutlined, SearchOutlined, SettingOutlined,
} from '@ant-design/icons';
import { Copyable } from '../ui/index.tsx';
import { Icon } from '../../asset/icon/index.tsx';
import { useStore } from '../../store.tsx';
import { api } from '../../api/client.ts';
import { useDefaultEntry } from '../../util/useDefaultEntry.ts';
import { copyText, entryHash, entryRefText } from '../../util/entryRef.ts';
import { useSidebarShell } from './useSidebarShell.ts';
import type { Boot } from '../../../../shared/model.ts';
import type { TreeNode } from '../../../../shared/tree.ts';

type DataNode = NonNullable<TreeProps['treeData']>[number];

/** 侧栏三态：expanded 展开 / collapsed 52px icon 轨 / hidden 完全隐藏。状态机在 App，落盘 `nx-sk-sidebar-state`。 */
export type SbState = 'expanded' | 'collapsed' | 'hidden';

/** 静态工具页（附件 / 导出导入 / 设置）。component 仅供 App 渲染，侧栏不读。 */
export interface NavViewItem {
  id: string;
  title: string;
  order?: number;
  kind: 'view';
  component?: unknown;
}

export interface SidebarNav {
  tools: NavViewItem[];
  all: Array<{ id: string; title: string; kind: 'view'; [k: string]: unknown }>;
}

interface ResourceHit {
  locator: string;
  kind: string;
  title: string;
  subtitle: string;
  entryId?: string;
  key?: string;
}

/** 条目节点 key：v15 起树只有条目 id。 */
export const entryKey = (entryId: string) => entryId;

const TOOL_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  files: PaperClipOutlined,
  settings: SettingOutlined,
};

const SB_EXP_KEY = 'nx-sk-sidebar-expanded';

function loadExpanded(): Key[] {
  try {
    const raw = localStorage.getItem(SB_EXP_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

const fullUrl = (hash: string) => `${window.location.origin}${window.location.pathname}${hash}`;

/** 侧栏第二行的更新时间：ISO → 本地 YYYY-MM-DD（无效/缺失返回空串）。 */
function fmtUpdated(iso: unknown): string {
  if (!iso) return '';
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return '';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function withCtx(items: MenuProps['items'], row: ReactNode) {
  if (!items || items.length === 0) return row;
  return (
    <Dropdown trigger={['contextMenu']} menu={{ items }}>
      {row}
    </Dropdown>
  );
}

interface AppSidebarProps {
  boot: Boot | null;
  nav: SidebarNav;
  currentId: string;
  entryId: string;
  tree: TreeNode[];
  onGo: (id: string) => void;
  onOpenEntry: (entryId: string, focus?: string) => void;
  /** 在某个条目下新建子条目；parent=null 表示根。模板在创建弹窗里显式选择。 */
  onAddEntry: (parent: string | null) => void;
  /** 拖动条目：parent 为目标父级；before/after 是插到某个兄弟前/后（二选一）。 */
  onMoveEntry: (id: string, parent: string | null, before?: string, after?: string) => Promise<void>;
  /** #67：右键删除条目（整棵子树；确认弹窗由调用方给）。 */
  onRemoveEntry: (id: string, title: string) => void | Promise<void>;
  /** 侧栏三态 + 浮层开关：状态机与落盘在 App，本组件只渲染与上报。 */
  sbState: SbState;
  /** hidden 态下浮层是否打开（浮层就是同一个 aside 换 fixed 定位）。 */
  floatOpen: boolean;
  onSbState: (next: SbState) => void;
  onFloatOpen: (open: boolean) => void;
}

export default function AppSidebar({
  boot, nav, currentId, entryId, tree, onGo, onOpenEntry, onAddEntry, onMoveEntry, onRemoveEntry,
  sbState, floatOpen, onSbState, onFloatOpen,
}: AppSidebarProps) {
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Key[]>(loadExpanded);
  const { toast } = useStore();

  // —— 三态壳交互（三段拖拽 / 左缘热区浮层 / Esc / Ctrl+K）：见 useSidebarShell.ts ——
  const { sbW, dragSb, dragPhase, startSbDrag, resetSbW, searchRef, floatRef } = useSidebarShell({
    sbState, floatOpen, onSbState, onFloatOpen,
  });

  useEffect(() => {
    try { localStorage.setItem(SB_EXP_KEY, JSON.stringify(expanded.map(String))); } catch { /* 隐私模式 */ }
  }, [expanded]);

  const toggleExpand = useCallback((key: Key) => {
    setExpanded((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }, []);

  // 首次加载 / 数据刷新：默认展开所有有子条目的节点（Lion 的「目录一眼看到层级」）。
  useEffect(() => {
    if (!tree.length) return;
    setExpanded((prev) => {
      if (prev.length) return prev;
      return tree.filter((n) => n.hasChildren).map((n) => entryKey(n.id));
    });
  }, [tree]);

  const needle = q.trim().toLowerCase();

  // —— 全局资源检索：保留原能力（字段 / 条目）——
  const [hits, setHits] = useState<ResourceHit[]>([]);
  const [hitsBusy, setHitsBusy] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (!term) { setHits([]); setHitsBusy(false); return undefined; }
    let dead = false;
    setHitsBusy(true);
    const timer = setTimeout(async () => {
      try {
        const d = await api<{ items: ResourceHit[] }>(`/api/resources/search?q=${encodeURIComponent(term)}`);
        if (!dead) setHits(d.items || []);
      } catch {
        if (!dead) setHits([]);
      } finally {
        if (!dead) setHitsBusy(false);
      }
    }, 250);
    return () => { dead = true; clearTimeout(timer); };
  }, [q]);

  const hitGroups = useMemo(() => {
    const isOwn = (r: ResourceHit) => r.kind === 'field'
      && !!entryId && (!r.entryId || r.entryId === entryId);
    const ownFields: ResourceHit[] = [];
    const globalFields: ResourceHit[] = [];
    const entryHits: ResourceHit[] = [];
    for (const r of hits) {
      if (r.kind === 'field') (isOwn(r) ? ownFields : globalFields).push(r);
      else if (r.kind === 'entry') entryHits.push(r);
    }
    return { ownFields, globalFields, entryHits };
  }, [hits, entryId]);

  const openHit = useCallback((r: ResourceHit) => {
    if (floatOpen) onFloatOpen(false); // 浮层里点搜索结果：跳走后顺手收层
    if (r.kind === 'field') {
      onOpenEntry(r.entryId || entryId || '', r.key);
    } else if (r.kind === 'entry') {
      onOpenEntry(r.entryId || '');
    }
  }, [onOpenEntry, entryId, floatOpen, onFloatOpen]);

  // 节点 key 就是条目 id。
  const parseKey = useCallback((key: string): { id: string } | null => (key ? { id: key } : null), []);

  /** 目标是不是自己的后代：拖拽落点必须排除，否则后端成环检查会拒绝。 */
  const isDescendant = useCallback((id: string, ancestor: string): boolean => {
    let cur = tree.find((n) => n.id === id);
    const seen = new Set<string>();
    while (cur?.parent && !seen.has(cur.parent)) {
      if (cur.parent === ancestor) return true;
      seen.add(cur.parent);
      cur = tree.find((n) => n.id === cur!.parent);
    }
    return false;
  }, [tree]);

  const nodeDraggable = useCallback((node: DataNode) => {
    if (needle) return false;
    return !!parseKey(String(node.key));
  }, [needle, parseKey]);

  // —— Notion 式拖拽：自己接管 drag 事件，不靠 antd 的 dropToGap ——
  // rc-tree 只有「拖到左边空白」才算放进节点，垂直中线永远算 after；这和 Notion 的
  // 「落在行中央 = 收成子条目」不一致。这里在捕获阶段算行内三分区，先一步拦掉 antd。
  const dragFrom = useRef<string | null>(null);
  const dropPainted = useRef<{ node: HTMLElement; cls: string } | null>(null);

  const clearDropPaint = useCallback(() => {
    if (dropPainted.current) dropPainted.current.node.classList.remove(dropPainted.current.cls);
    dropPainted.current = null;
  }, []);

  const dropZoneOf = useCallback((row: HTMLElement, clientY: number): 'before' | 'inside' | 'after' => {
    const rect = row.getBoundingClientRect();
    const ratio = rect.height ? (clientY - rect.top) / rect.height : 0.5;
    if (ratio < 0.3) return 'before';
    if (ratio > 0.7) return 'after';
    return 'inside';
  }, []);

  const searchRow = useCallback((target: EventTarget | null): { row: HTMLElement; node: HTMLElement; id: string } | null => {
    const el = target as HTMLElement | null;
    // dragstart 的 target 是整个 .ant-tree-treenode（行是它的后代），dragover/drop 的 target 才常是 .sb-row
    const row = (el?.closest?.('.sb-row') || el?.querySelector?.('.sb-row')) as HTMLElement | null;
    const node = row?.closest?.('.ant-tree-treenode') as HTMLElement | null;
    if (!row || !node) return null;
    const id = row.dataset.entryId || '';
    return id ? { row, node, id } : null;
  }, []);

  const handleDragStartCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    const hit = searchRow(e.target);
    dragFrom.current = hit?.id || null;
    clearDropPaint();
  }, [searchRow, clearDropPaint]);

  const handleDragOverCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    const from = dragFrom.current;
    const hit = searchRow(e.target);
    if (!from || !hit || hit.id === from || isDescendant(hit.id, from)) {
      clearDropPaint();
      return;
    }
    const zone = dropZoneOf(hit.row, e.clientY);
    const cls = `notion-drop-${zone}`;
    if (dropPainted.current?.node !== hit.node || dropPainted.current.cls !== cls) {
      clearDropPaint();
      hit.node.classList.add(cls);
      dropPainted.current = { node: hit.node, cls };
    }
    // 必须在 capture 里吃掉，否则 rc-tree 会按自己的 dropToGap 再画一套落点
    e.preventDefault();
    e.stopPropagation();
  }, [searchRow, isDescendant, dropZoneOf, clearDropPaint]);

  const handleDropCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    const from = dragFrom.current;
    const hit = searchRow(e.target);
    clearDropPaint();
    dragFrom.current = null;
    if (!from || !hit || hit.id === from || isDescendant(hit.id, from)) return;
    const zone = dropZoneOf(hit.row, e.clientY);
    e.preventDefault();
    e.stopPropagation();
    if (zone === 'inside') {
      const key = entryKey(hit.id);
      setExpanded((prev) => (prev.includes(key) ? prev : [...prev, key]));
      void onMoveEntry(from, hit.id).catch((err) => toast((err as Error)?.message || String(err), 'bad'));
      return;
    }
    const target = tree.find((n) => n.id === hit.id);
    const parent = target?.parent ?? null;
    const before = zone === 'before' ? hit.id : undefined;
    const after = zone === 'after' ? hit.id : undefined;
    void onMoveEntry(from, parent, before, after).catch((err) => toast((err as Error)?.message || String(err), 'bad'));
  }, [searchRow, isDescendant, dropZoneOf, clearDropPaint, tree, onMoveEntry, toast]);

  const handleDragEndCapture = useCallback(() => {
    dragFrom.current = null;
    clearDropPaint();
  }, [clearDropPaint]);

  // #70 → #164：默认条目（工作区条目）=「置顶」的真相来源。
  // 顶置是目录栏里的功能：条目行尾图钉（常显 accent 表示已置顶）+ 右键菜单都能置顶 / 取消；
  // 正文视图不再出现置顶条（用户原话「正文视图不该出现顶置，应该在目录栏当中出现条目的顶置功能pin」）。
  // 置顶范围（默认条目 + 子条目，按 entryScopeLimit 截断）仍由 `/api/status` 与 CLI 共用，不改口径。
  // #57：读值与切换收进 util/useDefaultEntry——与条目页共用同一份实现（切换失败 guard 弹 toast）。
  const { defaultEntryId, toggle: toggleDefault } = useDefaultEntry();

  const nodeMenu = useCallback((n: TreeNode): MenuProps['items'] => [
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
      onClick: () => toggleExpand(entryKey(n.id)),
    }] : []),
    { type: 'divider' as const },
    {
      key: 'remove',
      label: '删除条目',
      danger: true,
      onClick: () => { void onRemoveEntry(n.id, n.title || n.id); },
    },
  ], [onOpenEntry, onAddEntry, toast, toggleExpand, defaultEntryId, toggleDefault, onRemoveEntry]);

  // #53：选中条目的父目录链（nx-kv 同款层次感）——点开一个条目，它上面那条路径
  // （父 / 祖父…到根）整体晕一层，目录树立刻有「层次」。用 Set 承接，build 里 O(1) 查。
  const ancestorIds = useMemo(() => {
    const out = new Set<string>();
    if (!entryId) return out;
    let cur = tree.find((n) => n.id === entryId);
    const seen = new Set<string>();
    while (cur?.parent && !seen.has(cur.parent)) {
      seen.add(cur.parent);
      out.add(cur.parent);
      cur = tree.find((n) => n.id === cur!.parent);
    }
    return out;
  }, [tree, entryId]);

  const treeData = useMemo<DataNode[]>(() => {
    const children = new Map<string | null, TreeNode[]>();
    for (const n of tree) {
      const p = n.parent && tree.some((x) => x.id === n.parent) ? n.parent : null;
      const list = children.get(p) || [];
      list.push(n);
      children.set(p, list);
    }
    for (const list of children.values()) list.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id));

    // 用户评审 N04：长标题被截成「资阳农村商…」时，同前缀的几条分不出谁是谁。
    // 给「会被截断 / 同父级下有同前缀兄弟」的条目在第二行补区分信息：所属路径 + 更新时间。
    const prefixCount = new Map<string, number>();
    for (const n of tree) {
      const prefix = `${n.parent ?? ''}|${String(n.title || '（无标题）').slice(0, 4)}`;
      prefixCount.set(prefix, (prefixCount.get(prefix) || 0) + 1);
    }
    const pathOf = new Map<string, string>();
    const byId = new Map(tree.map((x) => [x.id, x]));
    for (const n of tree) {
      const names: string[] = [];
      const seen = new Set<string>([n.id]);
      let cur = n.parent ? byId.get(n.parent) : undefined;
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        names.unshift(cur.title || '（无标题）');
        cur = cur.parent ? byId.get(cur.parent) : undefined;
      }
      pathOf.set(n.id, names.join(' › '));
    }

    const matches = (n: TreeNode) => {
      if (!needle) return true;
      return [n.title, ...(n.tags || [])].some((x) => String(x || '').toLowerCase().includes(needle));
    };
    // 搜索：命中节点 + 祖先保留；整支没命中就剪掉
    const keep = new Set<string>();
    if (needle) {
      const markAncestors = (id: string) => {
        let cur = tree.find((x) => x.id === id);
        while (cur?.parent) {
          keep.add(cur.parent);
          cur = tree.find((x) => x.id === cur!.parent);
        }
      };
      for (const n of tree) if (matches(n)) { keep.add(n.id); markAncestors(n.id); }
    }

    const build = (parent: string | null): DataNode[] => (children.get(parent) || [])
      .filter((n) => !needle || keep.has(n.id))
      .map((n) => {
        const visibleKids = build(n.id);
        const fullTitle = n.title || '（无标题）';
        // 第二行区分信息：标题长（侧栏里会被截断）或同父级下有同前缀兄弟时才显示。
        const sharedPrefix = (prefixCount.get(`${n.parent ?? ''}|${fullTitle.slice(0, 4)}`) || 0) > 1;
        const longTitle = fullTitle.length > 9;
        let sub = '';
        if (sharedPrefix || longTitle) {
          const path = pathOf.get(n.id) || '';
          const when = fmtUpdated(n.updatedAt);
          const parts: string[] = [];
          if (path) parts.push(path);
          if (when) parts.push(when);
          if (!parts.length) {
            const tags = (n.tags || []).map((t) => `#${t}`);
            if (tags.length) parts.push(tags.slice(0, 2).join(' '));
            else if (n.childCount) parts.push(`${n.childCount} 个子条目`);
            else parts.push('根条目');
          }
          sub = parts.join(' · ');
        }
        const label = (
          <span
            className="sb-row"
            data-entry-id={n.id}
            title={fullTitle}
          >
            {n.hasChildren
              ? <FolderOpenOutlined className="sb-icon" />
              : <FileTextOutlined className="sb-icon sb-icon-leaf" />}
            <span className="sb-text">
              <span className="sb-label nowrap" title={fullTitle}>{fullTitle}</span>
              {sub ? <span className="sb-sub nowrap" title={sub}>{sub}</span> : null}
            </span>
            {typeof n.childCount === 'number' && n.childCount > 0 ? <span className="count">{n.childCount}</span> : null}
            <span className="sb-acts">
              <button
                type="button"
                className={`sb-add sb-pin-toggle${defaultEntryId === n.id ? ' on' : ''}`}
                title={defaultEntryId === n.id ? '取消置顶（清除默认条目）' : '置顶（设为默认条目）'}
                aria-label={defaultEntryId === n.id ? `取消置顶「${n.title}」` : `置顶「${n.title}」`}
                aria-pressed={defaultEntryId === n.id}
                onClick={(e) => { e.stopPropagation(); void toggleDefault(n.id); }}
              ><Icon name="pin" /></button>
              <button
                type="button"
                className="sb-add"
                title={`在「${n.title}」下新建子条目（默认空白）`}
                aria-label={`在「${n.title}」下新建子条目`}
                onClick={(e) => { e.stopPropagation(); if (floatOpen) onFloatOpen(false); onAddEntry(n.id); }}
              ><Icon name="plus" size="sm" /></button>
              <Dropdown trigger={['click']} menu={{ items: nodeMenu(n) }}>
                <button
                  type="button"
                  className="sb-add"
                  title="条目菜单"
                  aria-label={`条目「${n.title}」的菜单`}
                  onClick={(e) => e.stopPropagation()}
                >⋯</button>
              </Dropdown>
            </span>
          </span>
        );
        // #53：父目录链上的节点带 sb-ancestor 类（rc-tree 会把 treeData 节点的
        // className 透传到 .ant-tree-treenode 包裹层），底色走 --sb-ancestor。
        // 搜索过滤时不高亮——过滤树里路径不完整，晕了反而误导。
        return {
          key: entryKey(n.id),
          isLeaf: visibleKids.length === 0,
          children: visibleKids.length ? visibleKids : undefined,
          className: (!needle && ancestorIds.has(n.id)) ? 'sb-ancestor' : undefined,
          title: withCtx(nodeMenu(n), label),
        } as DataNode;
      });

    return build(null);
    // #57：defaultEntryId / toggleDefault 直接进了行内 label（图钉常显态与点击），
    // 依赖要如实列出——此前靠 nodeMenu 间接兜住，exhaustive-deps 一直报缺。
  }, [tree, needle, nodeMenu, onAddEntry, floatOpen, onFloatOpen, ancestorIds, defaultEntryId, toggleDefault]);

  const searchExpanded = useMemo<Key[] | null>(() => {
    if (!needle) return null;
    const keys: Key[] = [];
    const walk = (nodes: DataNode[]) => {
      for (const n of nodes) {
        if (n.children?.length) { keys.push(n.key); walk(n.children); }
      }
    };
    walk(treeData);
    return keys;
  }, [treeData, needle]);

  const visibleTools = useMemo(() => {
    if (!needle) return nav.tools;
    return nav.tools.filter((t) => t.title.toLowerCase().includes(needle));
  }, [nav.tools, needle]);

  const selectedKeys = useMemo(() => {
    if (entryId) return [entryKey(entryId)];
    return [];
  }, [entryId]);

  const onSelect = useCallback((keys: Key[], info: { node: DataNode }) => {
    const parsed = parseKey(String(info.node.key));
    if (!parsed) return;
    // #63：点父目录行 = 顺手展开/折叠（此前只有选中，展开得去点左边那个小三角）。
    // 与 caret 同一套 toggle；搜索过滤时跳过（此时 expandedKeys 由搜索接管，点了也不作数）。
    const node = tree.find((n) => n.id === parsed.id);
    if (!needle && node?.hasChildren) toggleExpand(entryKey(parsed.id));
    if (floatOpen) onFloatOpen(false); // 浮层里点条目：跳走后顺手收层
    // 再点已选节点也要重新打开（antd 会清空 keys，这里不受影响）
    onOpenEntry(parsed.id);
    void keys;
  }, [onOpenEntry, parseKey, floatOpen, onFloatOpen, tree, needle, toggleExpand]);

  const floating = sbState === 'hidden' && floatOpen;
  const asideOff = !floating && sbState !== 'expanded';

  return (
    <>
      <div className={`sb-host${sbState === 'hidden' && !floatOpen ? ' sb-host-none' : ''}`}>
        <aside
          ref={floatRef}
          className={`sb${floating ? ' sb-float' : ''}${asideOff ? ' sb-off' : ''}`}
          style={floating ? undefined : { width: sbW }}
        >
          <div className="sb-head">
            <span className="brand">
              <img src="/logo-rounded.png" alt="" />
              nx-sk
            </span>
            {boot ? <span className="ver mono">v{boot.app.version}</span> : null}
            <span className="grow" />
            {floating ? (
              <button
                type="button"
                className="sb-act"
                title="展开侧栏（回到固定位置）"
                aria-label="展开侧栏"
                onClick={() => { onFloatOpen(false); onSbState('expanded'); }}
              >
                <MenuUnfoldOutlined />
              </button>
            ) : (
              <button
                type="button"
                className="sb-act"
                title="收起为 icon 轨"
                aria-label="收起为 icon 轨"
                onClick={() => onSbState('collapsed')}
              >
                <MenuFoldOutlined />
              </button>
            )}
            {!floating ? (
              <button
                type="button"
                className="sb-act"
                title="完全隐藏（鼠标移到屏幕左缘可再唤出）"
                aria-label="隐藏侧栏"
                onClick={() => onSbState('hidden')}
              >
                <EyeInvisibleOutlined />
              </button>
            ) : null}
          </div>

          <div className="sb-search">
            <Input
              ref={searchRef}
              size="small"
              allowClear
              variant="borderless"
              prefix={<SearchOutlined className="sb-icon" />}
              suffix={!q ? <kbd className="sb-kbd">Ctrl K</kbd> : null}
              placeholder="搜索条目 / 字段"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          <div className="sb-new">
            <button
              type="button"
              className="btn small ghost sb-new-btn"
              onClick={() => { if (floatOpen) onFloatOpen(false); onAddEntry(null); }}
              title="在根目录新建条目（可从现有条目复制结构）"
            >
              <Icon name="plus" size="sm" />
              新建条目
            </button>
          </div>

      {needle ? (
        <div className="sb-results" data-testid="sb-results">
          {hitsBusy && !hits.length ? <div className="hint pad">检索中…</div> : null}
          {!hitsBusy && !hits.length ? <div className="hint pad">没有命中的字段 / 条目</div> : null}
          <ResultGroup title="当前条目字段" items={hitGroups.ownFields} onOpen={openHit} />
          <ResultGroup title="全局字段" items={hitGroups.globalFields} onOpen={openHit} />
          <ResultGroup title="条目" items={hitGroups.entryHits} onOpen={openHit} />
        </div>
      ) : null}

      <div
        className="sb-tree"
        onDragStartCapture={handleDragStartCapture}
        onDragOverCapture={handleDragOverCapture}
        onDropCapture={handleDropCapture}
        onDragEndCapture={handleDragEndCapture}
      >
        {treeData.length ? (
          <Tree
            blockNode
            // #41：展开箭头是细描边 chevron（自绘）——antd 的 caret 系图标（含 CaretDownOutlined）
            // 名字带 Outlined 但路径仍是实心三角。折叠转向靠 SbCaret 自带的
            // ant-tree-switcher-icon 类接 antd 的 switcher_close 规则，见组件处的注释。
            switcherIcon={<SbCaret />}
            draggable={{ icon: false, nodeDraggable }}
            treeData={treeData}
            selectedKeys={selectedKeys}
            expandedKeys={searchExpanded ?? expanded}
            onExpand={(keys) => { if (!searchExpanded) setExpanded(keys); }}
            onSelect={onSelect}
          />
        ) : (
          <div className="hint pad">还没有条目</div>
        )}
      </div>

      {visibleTools.length ? (
        <nav className="sb-tools" aria-label="工具">
          {visibleTools.map((t) => (
            <div key={t.id}>
              {withCtx(viewMenu(t, onGo, toast), (
                <button
                  type="button"
                  className={`sb-tool${currentId === t.id ? ' on' : ''}`}
                  title={t.title}
                  onClick={() => { if (floatOpen) onFloatOpen(false); onGo(t.id); }}
                >
                  {toolIcon(t.id)}
                  <span className="sb-label nowrap">{t.title}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
      ) : null}

      {boot ? (
        <div className="sb-foot">
          <Tooltip title={`存储目录：${boot.storePathRaw}`} placement="top">
            <span className="sb-store nowrap">
              <Copyable className="mono" text={boot.storePathRaw}>{boot.storePath}</Copyable>
            </span>
          </Tooltip>
        </div>
      ) : null}

        </aside>

        {/* icon 轨（collapsed 态）：轨上 » 展开整栏；底部保留隐藏 + 工具页直达（nx-kv 同序：隐藏在最前）。
            与 aside 常挂共存——切态只翻 display，树 DOM 不重挂。 */}
        <nav className={`sb-rail${sbState === 'collapsed' ? '' : ' sb-off'}`} aria-label="侧栏快捷轨">
          <button
            type="button"
            className="sb-rail-main"
            title="展开目录"
            aria-label="展开目录"
            onClick={() => onSbState('expanded')}
          >
            <MenuUnfoldOutlined className="sb-rail-exp" />
            <span className="sb-rail-label">目录</span>
          </button>
          <div className="sb-rail-acts">
            <button
              type="button"
              className="sb-rail-act"
              title="完全隐藏（鼠标移到屏幕左缘可再唤出）"
              aria-label="隐藏侧栏"
              onClick={() => onSbState('hidden')}
            >
              <EyeInvisibleOutlined />
            </button>
            {nav.tools.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`sb-rail-act${currentId === t.id ? ' on' : ''}`}
                title={t.title}
                aria-label={t.title}
                onClick={() => onGo(t.id)}
              >
                {toolIcon(t.id)}
              </button>
            ))}
          </div>
        </nav>

        {sbState !== 'hidden' ? (
          <div
            className={`sb-resizer${dragSb ? ' active' : ''}${dragPhase === 'detent' ? ' detent' : ''}${dragPhase === 'collapse' || dragPhase === 'hide' ? ' cross' : ''}`}
            title="拖动调整侧栏宽度（吸附带锁死下限 · 压过轨宽收成 icon 轨 · 再往左完全隐藏；双击恢复默认）"
            onMouseDown={startSbDrag}
            onDoubleClick={resetSbW}
          />
        ) : null}

        {/* 拖拽阶段气泡：轨上右拖时只报「松手完成展开」这一条（吸附/切轨不再出文案）。
            hidden 档宿主 display:none，气泡随之消失。 */}
        {dragPhase === 'reopen' ? <div className="sb-tip">松手完成展开</div> : null}
      </div>
    </>
  );
}

// #41：侧栏展开箭头——细描边 chevron（fill:none + stroke），取代 antd 的实心 caret。
// 类名自带 ant-tree-switcher-icon：antd 的折叠转向规则是
// `.ant-tree-switcher_close .ant-tree-switcher-icon svg`（svg 必须是它的后代），
// 本地构建实测 antd 不给克隆进来的 switcherIcon 合并类，自己带上才挂得上这条规则。
const SbCaret = () => (
  <span className="sb-caret ant-tree-switcher-icon">
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 6.2 8 9.7l3.5-3.5" />
    </svg>
  </span>
);

const toolIcon = (id: string) => {
  const Icon = TOOL_ICONS[id] || ProfileOutlined;
  return <Icon className="sb-icon" />;
};

const viewMenu = (
  t: NavViewItem,
  onGo: (id: string) => void,
  toast: (msg: string, kind?: 'ok' | 'bad') => void,
): MenuProps['items'] => [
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

function ResultGroup({ title, items, onOpen }: {
  title: string;
  items: ResourceHit[];
  onOpen: (r: ResourceHit) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="sb-result-group">
      <div className="sb-result-title">{title}</div>
      {items.slice(0, 40).map((r) => (
        <button
          type="button"
          key={`${r.kind}:${r.locator}`}
          className="sb-result-row"
          title={`${r.locator}\n${r.subtitle}`}
          onClick={() => onOpen(r)}
        >
          {r.kind === 'field'
            ? <ProfileOutlined className="sb-icon" />
            : <FileTextOutlined className="sb-icon sb-icon-leaf" />}
          <span className="sb-label nowrap">{r.title}</span>
          <span className="sb-result-sub nowrap">{r.subtitle}</span>
        </button>
      ))}
      {items.length > 40 ? <div className="hint pad">…另有 {items.length - 40} 项</div> : null}
    </div>
  );
}
