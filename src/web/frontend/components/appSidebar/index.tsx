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
//
// #175 交互质感（视频《同样是侧边栏，为什么差这么多？》六条）：
//   - 滑动式选中指示器：SbIndicator 的高亮药丸跟着选中行滑过去（树行与底部工具行各一块）。
//   - 平滑折叠：宽度收放过渡 + 内容淡出淡入，右侧内容随宿主宽度同步伸缩。
//   - 手风琴式子菜单：展开箭头旋转 + 子行错落淡入，高度由 antd collapse motion 让下方自然让位。
//   - 悬浮式二级菜单：收起为 icon 轨后，悬停 / 点击「目录」直接浮出完整侧栏（临时浮层，不改三态）。
//   - 拖拽调宽：沿用三段手感（sbWidthDrag + useSidebarShell）。
//   - 拖拽排序：拖起时源行半透明，落点行以下整体让位，松手落到新位置。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, Key } from 'react';
import { Dropdown, Tree, Input } from 'antd';
import type { MenuProps, TreeProps } from 'antd';
import {
  EyeInvisibleOutlined, FileTextOutlined, FolderOpenOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, SearchOutlined,
} from '@ant-design/icons';
import { Icon } from '../../asset/icon/index.tsx';
import { useStore } from '../../store.tsx';
import { api } from '../../api/client.ts';
import { useSidebarShell } from './useSidebarShell.ts';
import { useSidebarMotion } from './useSidebarMotion.ts';
import { loadExpandedKeys, SB_EXP_KEY } from './sbTreeData.ts';
import { buildNodeMenu, buildViewMenu } from './sbMenus.ts';
import { makeWayFrom, resolveDrop } from './sbDragDrop.ts';
import { ResultGroup, SbCaret, SbCollapseAllIcon, toolIcon, withCtx } from './sbParts.tsx';
import type { ResourceHit } from './sbParts.tsx';
import { SlidingIndicator, useSlidingIndicator } from './SbIndicator.tsx';
import NsPicker from './nsPicker.tsx';
import NsManage from './nsManage.tsx';
import NsForm from './nsForm.tsx';
import { useSidebarNs } from './useSidebarNs.ts';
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

/** 条目节点 key：v15 起树只有条目 id。 */
export const entryKey = (entryId: string) => entryId;

interface AppSidebarProps {
  boot: Boot | null;
  nav: SidebarNav;
  currentId: string;
  entryId: string;
  tree: TreeNode[];
  onGo: (id: string) => void;
  onOpenEntry: (entryId: string, focus?: string) => void;
  /** 在某个条目下新建子条目；parent=null 表示根。模板在创建弹窗里显式选择。 */
  onAddEntry: (parent: string | null, namespaceId?: string) => void;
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
  const [expanded, setExpanded] = useState<Key[] | null>(loadExpandedKeys);
  const { toast, reload } = useStore();
  // #96：命名空间（聚焦筛选 + CRUD），空间 CRUD 落库、聚焦落 localStorage。
  const ns = useSidebarNs(boot, tree, reload);

  // —— 三态壳交互（三段拖拽 / 左缘热区浮层 / Esc / Ctrl+K）：见 useSidebarShell.ts ——
  const { sbW, dragSb, dragPhase, startSbDrag, resetSbW, searchRef, floatRef } = useSidebarShell({
    sbState, floatOpen, onSbState, onFloatOpen,
  });

  // —— #175：折叠 / 展开过渡 + icon 轨悬浮式二级菜单（状态与计时在 useSidebarMotion.ts）——
  const {
    animW, animCls, requestSbState, expandAnimated,
    railPeek, openRailPeekNow, enterRailDir, leaveRailDir, closeRailPeekNow, clearPeekTimer,
  } = useSidebarMotion({ sbState, sbW, onSbState });

  // 浮层态：hidden 的左缘热区浮层，或 collapsed 轨的悬浮二级菜单——同一个 aside 切 fixed。
  const peekVisible = (sbState === 'hidden' && floatOpen) || (sbState === 'collapsed' && railPeek);
  const asideOff = !peekVisible && sbState !== 'expanded';

  const closeOverlay = useCallback(() => {
    if (floatOpen) onFloatOpen(false);
    if (railPeek) closeRailPeekNow();
  }, [floatOpen, onFloatOpen, railPeek, closeRailPeekNow]);

  useEffect(() => {
    if (expanded === null) return;
    try { localStorage.setItem(SB_EXP_KEY, JSON.stringify(expanded.map(String))); } catch { /* 隐私模式 */ }
  }, [expanded]);

  const toggleExpand = useCallback((key: Key) => {
    setExpanded((prev) => {
      const list = prev ?? [];
      return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
    });
  }, []);

  // #176：收起全部条目 = 折叠所有目录（只剩根行）。落盘空数组，刷新后保持全收起；
  // 搜索过滤时展开态由 searchExpanded 接管，不收合（按钮同态置灰）。
  const collapseAll = useCallback(() => { setExpanded([]); }, []);

  // 首次加载且从没落过盘（expanded === null）：按设置 sidebarDefaultExpand 决定父目录
  // 全展开（默认，现状观感）还是全收起（任务 #66）。已落盘就尊重上次选择——包括用户
  // 主动收起后的空数组，不再被数据刷新重新撑开。
  const sidebarDefaultExpand = boot?.settings?.sidebarDefaultExpand !== false;
  useEffect(() => {
    if (!tree.length || expanded !== null) return;
    if (!sidebarDefaultExpand) { setExpanded([]); return; }
    const dirs = tree.filter((n) => n.hasChildren).map((n) => entryKey(n.id));
    // 树里还没有目录就保持 null，等首个目录出现时再按设置默认展开
    if (dirs.length) setExpanded(dirs);
  }, [tree, expanded, sidebarDefaultExpand]);

  const needle = q.trim().toLowerCase();
  const canCollapseAll = !needle && !!expanded?.length;
  /** #96：命名空间聚焦筛选（搜索时按全库检索，不由空间限制）。 */
  const inFocus = useCallback((id: string) => ns.inFocus(id, !!needle), [ns.inFocus, needle]);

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
    closeOverlay(); // 浮层里点搜索结果：跳走后顺手收层
    if (r.kind === 'field') {
      onOpenEntry(r.entryId || entryId || '', r.key);
    } else if (r.kind === 'entry') {
      onOpenEntry(r.entryId || '');
    }
  }, [onOpenEntry, entryId, closeOverlay]);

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

  // —— Notion 式拖拽 + 让位：#175 对照视频「⑥ 菜单拖拽排序」——
  // 1) 拖起时缓存每行的布局几何（id/top/height），之后所有判定都用这份基准：让位动画只改
  //    transform，不改变基准，指针不会在让位的缝隙里来回跳。
  // 2) 落点照旧三区（上 30% before / 中 inside / 下 30% after），继续拦掉 antd 的 dropToGap。
  // 3) 落点不是自己也不成环时：落点起整体 translateY(源行高) 让出空位（CSS 带过渡），
  //    松手后树重排、空位由拖起的条目填上。
  // 节点引用不缓存：rc-tree 拖拽态一变会重渲 DOM（className 重写会把 DOM 上直接加的类抹掉），
  // 所以每次都按 id 现查节点，并且用「实际 DOM 上有没有这个类」当生效判据、被抹了就补上。
  interface DragRow { id: string; top: number; height: number }
  const treeScrollRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLElement | null>(null);
  const dragFrom = useRef<string | null>(null);
  const dragRowsRef = useRef<DragRow[]>([]);
  const dragSrcHRef = useRef(0);
  const paintRef = useRef<{ targetId: string; cls: string; shiftedIds: string[] } | null>(null);

  const nodeById = useCallback((id: string): HTMLElement | null => {
    const box = treeScrollRef.current;
    if (!box) return null;
    const row = Array.from(box.querySelectorAll<HTMLElement>('.sb-row'))
      .find((r) => r.dataset.entryId === id);
    return (row?.closest('.ant-tree-treenode') as HTMLElement | null) || null;
  }, []);

  const clearDropPaint = useCallback(() => {
    const p = paintRef.current;
    if (p) {
      nodeById(p.targetId)?.classList.remove(p.cls);
      for (const id of p.shiftedIds) {
        const el = nodeById(id);
        if (el) el.style.transform = '';
      }
    }
    paintRef.current = null;
  }, [nodeById]);

  const resetDrag = useCallback(() => {
    clearDropPaint();
    if (dragFrom.current) nodeById(dragFrom.current)?.classList.remove('sb-dragging');
    dragFrom.current = null;
    dragRowsRef.current = [];
    dragSrcHRef.current = 0;
  }, [clearDropPaint, nodeById]);

  useEffect(() => resetDrag, [resetDrag]);

  const sourceRowOf = useCallback((target: EventTarget | null): { row: HTMLElement; node: HTMLElement; id: string } | null => {
    const el = target as HTMLElement | null;
    // dragstart 的 target 是整个 .ant-tree-treenode（行是它的后代）；兜底再往上/往下找一次
    const row = (el?.closest?.('.sb-row') || el?.querySelector?.('.sb-row')) as HTMLElement | null;
    const node = row?.closest?.('.ant-tree-treenode') as HTMLElement | null;
    const id = row?.dataset.entryId || '';
    return row && node && id ? { row, node, id } : null;
  }, []);

  const handleDragStartCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    resetDrag();
    const src = sourceRowOf(e.target);
    const box = treeScrollRef.current;
    if (!src || !box) return;
    src.node.classList.add('sb-dragging');
    dragFrom.current = src.id;
    dragSrcHRef.current = Math.round(src.row.getBoundingClientRect().height);
    dragRowsRef.current = Array.from(box.querySelectorAll<HTMLElement>('.sb-row')).map((row) => {
      const r = row.getBoundingClientRect();
      const id = row.dataset.entryId || '';
      return id && row.closest('.ant-tree-treenode') ? { id, top: r.top, height: r.height } : null;
    }).filter((x): x is DragRow => !!x);
    // 拦掉 rc-tree 自己的拖拽：它的 dragenter/dragover 会 setState 重渲，把这里的让位类与
    // transform 一起抹掉（还画一套 dropToGap 落点）。落点视觉与语义全由本组件接管。
    e.stopPropagation();
  }, [resetDrag, sourceRowOf]);

  const handleDragOverCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    const from = dragFrom.current;
    const rows = dragRowsRef.current;
    if (!from || !rows.length) return;
    e.stopPropagation();
    // rc-tree 的状态更新可能重写源行 className：高亮每次现补
    const srcNode = nodeById(from);
    if (srcNode && !srcNode.classList.contains('sb-dragging')) srcNode.classList.add('sb-dragging');
    const hit = resolveDrop(rows, e.clientY);
    if (!hit) { clearDropPaint(); return; }
    const target = rows[hit.index];
    if (target.id === from || isDescendant(target.id, from)) { clearDropPaint(); return; }
    const cls = `notion-drop-${hit.zone}`;
    const wayFrom = makeWayFrom(hit.index, hit.zone);
    const shiftedIds = wayFrom >= 0 ? rows.slice(wayFrom).map((r) => r.id) : [];
    const targetNode = nodeById(target.id);
    const p = paintRef.current;
    const intact = !!targetNode && !!p && p.targetId === target.id && p.cls === cls
      && targetNode.classList.contains(cls)
      && shiftedIds.length === p.shiftedIds.length
      && shiftedIds.every((id, i) => p.shiftedIds[i] === id && !!nodeById(id)?.style.transform);
    if (!intact && targetNode) {
      clearDropPaint();
      targetNode.classList.add(cls);
      for (const id of shiftedIds) {
        const el = nodeById(id);
        if (el) el.style.transform = `translateY(${dragSrcHRef.current}px)`;
      }
      paintRef.current = { targetId: target.id, cls, shiftedIds };
    }
    // 必须在 capture 里吃掉，否则 rc-tree 会按自己的 dropToGap 再画一套落点
    e.preventDefault();
    e.stopPropagation();
  }, [nodeById, isDescendant, clearDropPaint]);

  const handleDropCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    const rows = dragRowsRef.current;
    const from = dragFrom.current;
    const hit = resolveDrop(rows, e.clientY);
    const target = hit ? rows[hit.index] : null;
    resetDrag();
    if (from) e.stopPropagation();
    if (!from || !hit || !target || target.id === from || isDescendant(target.id, from)) return;
    e.preventDefault();
    if (hit.zone === 'inside') {
      const key = entryKey(target.id);
      setExpanded((prev) => {
        const list = prev ?? [];
        return list.includes(key) ? list : [...list, key];
      });
      void onMoveEntry(from, target.id).catch((err) => toast((err as Error)?.message || String(err), 'bad'));
      return;
    }
    const targetNode = tree.find((n) => n.id === target.id);
    const parent = targetNode?.parent ?? null;
    const before = hit.zone === 'before' ? target.id : undefined;
    const after = hit.zone === 'after' ? target.id : undefined;
    void onMoveEntry(from, parent, before, after).catch((err) => toast((err as Error)?.message || String(err), 'bad'));
  }, [resetDrag, isDescendant, tree, onMoveEntry, toast]);

  const handleDragEndCapture = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (dragFrom.current) e.stopPropagation();
    resetDrag();
  }, [resetDrag]);

  /** dragenter / dragleave 也拦掉：rc-tree 靠它们置 hover 态并重渲，会抹掉让位视觉。 */
  const blockRcDrag = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (dragFrom.current) e.stopPropagation();
  }, []);

  // 默认条目（置顶）已整体退役：目录栏不再有置顶图钉，命令行一律显式带条目定位。
  const nodeMenu = useCallback((n: TreeNode): MenuProps['items'] => buildNodeMenu(n, {
    onOpenEntry,
    onAddEntry,
    toast,
    toggleExpand: (key) => toggleExpand(key),
    onRemoveEntry,
  }), [onOpenEntry, onAddEntry, toast, toggleExpand, onRemoveEntry]);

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
      .filter((n) => (!needle || keep.has(n.id)) && inFocus(n.id))
      .map((n) => {
        const visibleKids = build(n.id);
        const fullTitle = n.title || '（无标题）';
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
            </span>
            {typeof n.childCount === 'number' && n.childCount > 0 ? <span className="count">{n.childCount}</span> : null}
            <span className="sb-acts">
              <button
                type="button"
                className="sb-add"
                title={`在「${n.title}」下新建子条目（默认空白）`}
                aria-label={`在「${n.title}」下新建子条目`}
                onClick={(e) => { e.stopPropagation(); closeOverlay(); onAddEntry(n.id); }}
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
  }, [tree, needle, nodeMenu, onAddEntry, closeOverlay, ancestorIds, inFocus]);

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
    closeOverlay(); // 浮层里点条目：跳走后顺手收层
    // 再点已选节点也要重新打开（antd 会清空 keys，这里不受影响）
    onOpenEntry(parsed.id);
    void keys;
  }, [onOpenEntry, parseKey, closeOverlay, tree, needle, toggleExpand]);

  // —— #175：滑动指示器（树选中行 / 底部工具页各一块高亮药丸）——
  const indVisibleKey = `${sbState}|${peekVisible ? 1 : 0}`;
  const treeIndSignal = useMemo(
    () => ({ entryId, expanded, needle, tree, indVisibleKey }),
    [entryId, expanded, needle, tree, indVisibleKey],
  );
  const toolIndSignal = useMemo(
    () => ({ currentId, tools: nav.tools, indVisibleKey }),
    [currentId, nav.tools, indVisibleKey],
  );
  const treeInd = useSlidingIndicator(treeScrollRef, '.ant-tree-treenode-selected', treeIndSignal);
  const toolInd = useSlidingIndicator(toolsRef, '.sb-tool.on', toolIndSignal);

  return (
    <>
      <div className={`sb-host${sbState === 'hidden' && !floatOpen ? ' sb-host-none' : ''}`}>
        <aside
          ref={floatRef}
          className={`sb${peekVisible ? ' sb-float' : ''}${asideOff ? ' sb-off' : ''}${animW !== null ? ' sb-anim' : ''}${animCls ? ` ${animCls}` : ''}`}
          style={peekVisible ? undefined : { width: animW ?? sbW }}
          onMouseEnter={clearPeekTimer}
          onMouseLeave={leaveRailDir}
        >
          {/* 任务 #73：#71 把「收起 / 隐藏」两颗图标钮挪去了搜索框后面，主人纠偏——
              「不要动我的折叠收起btn，还原回去」。现在还原回头部行右侧（#71 改动前的位置，
              见 98901c6）。图标、title / aria-label、点击行为一律不变，只改位置。 */}
          {/* 任务 #98：主人批注「此处改为 namespace 的位置」——头部行以命名空间选择器开头
              （原 span.brand 的位置），搜索行里挤着的 picker 挪上来。brand 不再占文字位，
              缩成 20px 小 logo 挂在 picker 左侧当身份标识（口径 A）；版本号与右侧两颗钮不动。
              窄轨（expanded 拖到下限）与浮层态（sb-float 264px）下 picker 随 flex 收缩截断，
              弹出面板是 body portal 的 fixed 定位，不受 aside overflow 裁切。 */}
          <div className="sb-head">
            <img className="sb-logo" src="/logo-rounded.png" alt="" />
            <NsPicker
              namespaces={ns.namespaces}
              focusNs={ns.focusNs}
              onFocus={ns.setFocusNs}
              onNew={ns.onCreate}
              onManage={() => ns.setManageOpen(true)}
              searching={!!needle}
            />
            {boot ? <span className="ver mono">v{boot.app.version}</span> : null}
            <span className="grow" />
            {peekVisible ? (
              <button
                type="button"
                className="sb-act"
                title="展开侧栏（固定入布局）"
                aria-label="展开侧栏"
                onClick={() => {
                  if (floatOpen) onFloatOpen(false);
                  closeRailPeekNow();
                  expandAnimated();
                }}
              >
                <MenuUnfoldOutlined />
              </button>
            ) : (
              <button
                type="button"
                className="sb-act"
                title="收起为 icon 轨"
                aria-label="收起为 icon 轨"
                onClick={() => requestSbState('collapsed')}
              >
                <MenuFoldOutlined />
              </button>
            )}
            {!peekVisible ? (
              <button
                type="button"
                className="sb-act"
                title="完全隐藏（鼠标移到屏幕左缘可再唤出）"
                aria-label="隐藏侧栏"
                onClick={() => requestSbState('hidden')}
              >
                <EyeInvisibleOutlined />
              </button>
            ) : null}
          </div>

          {/* 任务 #73：主人从一开始要挪的就是「新建条目 + 收起全部条目」两颗钮——
              挪到搜索框后面（沿用 #71 对菜单/预览两颗图标钮用过的同款布局手法：跟在输入框后面一行）。
              任务 #98：原先挤在这一行的 NsPicker 已挪去头部行（brand 原位），
              label.ns-picker-wrap 挂载点随之删掉，搜索行只剩输入框 + 两颗钮。 */}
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
            {/* #75：纯加号 icon 钮，规格与右侧 .sb-collapse-all 一致；文字删了，
                accessible name 靠 aria-label 撑住（tests/web-no-entry-list.mjs 按 name 定位） */}
            <button
              type="button"
              className="sb-new-btn"
              onClick={() => { closeOverlay(); onAddEntry(null, ns.focusNs); }}
              title="在根目录新建条目（可从现有条目复制结构）"
              aria-label="新建条目"
            >
              <Icon name="plus" size="sm" />
            </button>
            <button
              type="button"
              className="sb-collapse-all"
              title={needle ? '搜索中展开由结果接管' : (expanded?.length ? '收起全部条目（折叠所有目录）' : '已全部收起')}
              aria-label="收起全部条目"
              data-testid="sb-collapse-all"
              disabled={!canCollapseAll}
              onClick={collapseAll}
            >
              <SbCollapseAllIcon />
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
        ref={treeScrollRef}
        onDragStartCapture={handleDragStartCapture}
        onDragEnterCapture={blockRcDrag}
        onDragLeaveCapture={blockRcDrag}
        onDragOverCapture={handleDragOverCapture}
        onDropCapture={handleDropCapture}
        onDragEndCapture={handleDragEndCapture}
      >
        <SlidingIndicator geom={treeInd} />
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
            expandedKeys={searchExpanded ?? expanded ?? []}
            onExpand={(keys) => { if (!searchExpanded) setExpanded(keys); }}
            onSelect={onSelect}
          />
        ) : (
          <div className="hint pad">还没有条目</div>
        )}
      </div>

      {visibleTools.length ? (
        <nav className="sb-tools" aria-label="工具" ref={toolsRef}>
          <SlidingIndicator geom={toolInd} />
          {visibleTools.map((t) => (
            <div key={t.id}>
              {withCtx(buildViewMenu(t, onGo, toast), (
                <button
                  type="button"
                  className={`sb-tool${currentId === t.id ? ' on' : ''}`}
                  title={t.title}
                  onClick={() => { closeOverlay(); onGo(t.id); }}
                >
                  {toolIcon(t.id)}
                  <span className="sb-label nowrap">{t.title}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
      ) : null}

        </aside>

        {/* icon 轨（collapsed 态）：悬停 / 点击「目录」直接浮出完整侧栏（#175 悬浮式二级菜单，不改三态）；
            底部保留隐藏 + 工具页直达（nx-kv 同序：隐藏在最前）。
            与 aside 常挂共存——切态只翻 display，树 DOM 不重挂。 */}
        <nav className={`sb-rail${sbState === 'collapsed' ? '' : ' sb-off'}`} aria-label="侧栏快捷轨">
          <button
            type="button"
            className="sb-rail-main"
            title="打开目录浮层（悬停预览 · 点开二级菜单）"
            aria-label="打开目录浮层"
            onMouseEnter={enterRailDir}
            onMouseLeave={leaveRailDir}
            onClick={openRailPeekNow}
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
                onClick={() => { closeRailPeekNow(); onGo(t.id); }}
              >
                {toolIcon(t.id)}
              </button>
            ))}
          </div>
        </nav>

        {ns.manageOpen ? (
          <NsManage
            namespaces={ns.namespaces}
            focusNs={ns.focusNs}
            entries={tree.map((t) => ({ id: t.id, title: t.title || '', namespaceIds: t.namespaceIds || [] }))}
            onClose={() => ns.setManageOpen(false)}
            onFocus={ns.setFocusNs}
            onEditName={(n) => ns.setForm({ id: n.id, name: n.name })}
            onRemove={(n) => void ns.onRemove(n)}
            onNew={ns.onCreate}
            onAddMember={(nsId, entryId, nsName) => void ns.onAddMember(nsId, entryId, nsName)}
            onRemoveMember={(nsId, entryId, nsName) => void ns.onRemoveMember(nsId, entryId, nsName)}
          />
        ) : null}
        {ns.form ? (
          <NsForm form={ns.form} onClose={() => ns.setForm(null)} onSave={ns.onSaveForm} />
        ) : null}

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
