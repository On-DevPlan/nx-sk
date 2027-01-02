import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import type { ThemeConfig } from 'antd';
import { Breadcrumb } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { VIEWS } from './route/registry.ts';
import type { ViewProps } from './route/registry.ts';
import { ErrorBoundary, Toasts, DialogHost } from './components/ui/index.tsx';
import { useStore, REFRESH_EVENT, SAVE_EVENT } from './store.tsx';
import { api } from './api/client.ts';
import { normalizeViewId, resolveActiveView } from './route/activeView.ts';
import AppSidebar from './components/appSidebar/index.tsx';
import type { SbState } from './components/appSidebar/index.tsx';
import { installScrollbarFade } from './components/global/scrollbar/index.ts';
import { ENTRY_VIEW_ID, entryHash, parseEntryRoute, peekHash } from './util/entryRef.ts';
import { requestNavigate } from './util/navigateGuard.ts';
import { DEFAULT_NAMESPACE_ID } from '../../shared/model.ts';
import { TopbarSlotContext } from './util/topbarSlot.ts';

/**
 * 规范深链：`#/entries?entry=<id>`（或工具页 `#/settings`）。
 * 旧模板深链 `#/<template>?entry=<id>` 一律归一到 `#/entries?entry=<id>`。
 */
function routeFromHash(): { view: string; entry: string; peek: string } {
  const parsed = parseEntryRoute(window.location.hash || '');
  const wanted = normalizeViewId(parsed.view);
  // 带 entry 的旧模板链接 / 空地址 → 条目视图；未知视图也回条目视图。
  const known = VIEWS.some((v) => v.id === wanted);
  const view = parsed.entry || !known ? ENTRY_VIEW_ID : wanted;
  return { view, entry: parsed.entry, peek: parsed.entry ? parsed.peek : '' };
}

/** 侧栏三态落盘 key（#33）：expanded / collapsed / hidden。旧的二态收起键迁移成 collapsed。 */
const SB_STATE_KEY = 'nx-sk-sidebar-state';
const SB_COLLAPSED_KEY_LEGACY = 'nx-sk-sidebar-collapsed';

function loadSbState(): SbState {
  try {
    const saved = localStorage.getItem(SB_STATE_KEY);
    if (saved === 'expanded' || saved === 'collapsed' || saved === 'hidden') return saved;
    if (localStorage.getItem(SB_COLLAPSED_KEY_LEGACY) === '1') return 'collapsed';
  } catch { /* 隐私模式 */ }
  try {
    // 窄屏默认完全隐藏：给内容让满宽，鼠标移到屏幕左缘唤回浮层。
    if (window.matchMedia('(max-width: 760px)').matches) return 'hidden';
  } catch { /* 无 matchMedia */ }
  return 'expanded';
}

/** antd 主题对齐面板口径。 */
const ANTD_THEME: ThemeConfig = {
  token: {
    colorPrimary: '#4b6b8a',
    colorInfo: '#4b6b8a',
    colorText: '#14161a',
    colorTextSecondary: '#635f59',
    borderRadius: 6,
    fontSize: 13,
    controlHeight: 28,
    colorBorder: 'rgba(55, 53, 47, .16)',
    colorBorderSecondary: 'rgba(55, 53, 47, .09)',
    colorBgContainer: '#ffffff',
    colorBgSpotlight: '#ffffff',
    colorTextLightSolid: '#14161a',
  },
  components: {
    Tooltip: {
      colorBgSpotlight: '#ffffff',
      colorTextLightSolid: '#14161a',
      boxShadowSecondary: '0 6px 24px rgba(20, 22, 26, .12), 0 1px 2px rgba(20, 22, 26, .06)',
    },
  },
};

interface CurrentView {
  id: string;
  [k: string]: unknown;
  title: string;
  component?: LazyExoticComponent<ComponentType<ViewProps>>;
}

export default function App() {
  const { boot, bootError, ui, uiRef, patchUi, reload, toast, dialog } = useStore();
  const [sbState, setSbStateRaw] = useState<SbState>(loadSbState);
  const [sbFloatOpen, setSbFloatOpen] = useState(false);
  // 任务 #71：顶栏插槽——条目页的动作组（完整度 / 大纲 / 打码 / 更多）渲染进这里，
  // 于是主区只剩一行头（顶栏），不再有第二条 sticky 条目头行。
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);
  const slotRef = useCallback((el: HTMLElement | null) => {
    // 只在拿到元素时写 state：卸载时的 null 不写，免得 StrictMode 的双挂载多闪一帧。
    if (el) setTopbarSlot(el);
  }, []);
  const [createBusy, setCreateBusy] = useState(false);
  const createPending = useRef(false);
  /** 三态统一入口：切换即落盘；离开 hidden 时顺手关掉浮层（浮层只在 hidden 态有意义）。 */
  const setSbState = useCallback((next: SbState) => {
    setSbStateRaw(next);
    if (next !== 'hidden') setSbFloatOpen(false);
    try { localStorage.setItem(SB_STATE_KEY, next); } catch { /* 隐私模式 */ }
  }, []);
  const setSbFloat = useCallback((open: boolean) => setSbFloatOpen(open), []);

  // 导航是**数据驱动**的：只有工具页（条目是首页内容视图）。
  // `all` 额外包含 `tab: false` 的隐藏视图（如 #/route 调试页）：它们不进导航，
  // 但要能被深链解析出来——否则地址栏敲了也只会静默落回条目页。
  const nav = useMemo(() => {
    const tools = VIEWS.filter((v) => v.tab !== false)
      .map((v) => ({ id: v.id, title: v.title, order: v.order, kind: 'view' as const, component: v.component }))
      .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    const all = VIEWS
      .map((v) => ({ id: v.id, title: v.title, order: v.order, kind: 'view' as const, component: v.component }))
      .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    return { tools, all };
  }, []);
  const booted = !!boot;
  const current = resolveActiveView(ui.view, nav.all, { booted });
  const currentId = current ? current.id : '';

  // 全局滚动条（任务 #48）：装一次全站覆盖——滚动那一拍渐显，停手约 0.7s 后淡出；
  // 卸载时摘掉监听并清掉所有 data-sb 标记。视觉在 components/global/scrollbar/scrollbar.css。
  useEffect(() => installScrollbarFade(), []);

  // 任务 #146：Ctrl/⌘+S 归内置保存——不让浏览器弹出「保存网页（为 HTML）」，
  // 改成广播 SAVE_EVENT，由当前页决定存什么（条目草稿 / 设置）。
  // 冒泡阶段：快捷键录入弹层在捕获阶段 stopPropagation，录 Ctrl+S 不会被这里抢走。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() !== 's' && e.code !== 'KeyS') return;
      // 更早的监听器（如字段自己的快捷键录入）已经消费了就让它去
      if (e.defaultPrevented) return;
      // 默认动作（浏览器保存网页）先统一拦掉；按住不放的重复键不再反复触发保存
      e.preventDefault();
      if (e.repeat) return;
      window.dispatchEvent(new Event(SAVE_EVENT));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // hash → ui：挂载时把深链里的选择写回 ui，之后交给 hashchange。
  // 用 ref 记住「上一次由 hash 解析出的视图」；地址栏是视图/条目选择的唯一真相，
  // 每次 hashchange 都按当前 hash 同步 ui，不依赖导航发起方先 patchUi 的那一次写入
  // （两者交错或只改了 hash 时，画面会停在旧视图/旧条目，要手动刷新才对齐，任务 #86）。
  const routeViewRef = useRef('');
  useEffect(() => {
    const from = routeFromHash();
    routeViewRef.current = from.view;
    patchUi({ view: from.view, ...(from.entry ? { entry: from.entry } : {}) });
    // 旧模板深链归一到规范地址（replaceState，不新增历史）。
    // 工具页允许带自己的查询参数（如 `#/files?file=<id>`）：只归一 path，不吞掉 ?file=；
    // 条目深链的 `?peek=<字段 key>` 同样保留（刷新后字段的 Peek 子页要能直接打开）。
    const canonical = from.entry
      ? (from.peek ? peekHash(from.entry, from.peek) : entryHash(from.entry))
      : `#/${from.view}`;
    const rawPath = (window.location.hash || '').replace(/^#/, '').split('?')[0];
    const pathDrift = rawPath !== `/${from.view}`;
    if (window.location.hash && (from.entry ? window.location.hash !== canonical : pathDrift)) {
      window.history.replaceState(null, '', canonical);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const on = () => {
      const from = routeFromHash();
      const prev = routeViewRef.current;
      routeViewRef.current = from.view;
      // 地址栏是视图的唯一真相：切视图、在同一视图内换条目深链，都要在本次 hashchange
      // 同步回 ui（只跳过同视图下没有 entry 的纯查询串变化，如 ?file= 定位）。
      // 以前「from.view 没变就不 patchUi」会让 `#/entries?entry=A` → `#/entries?entry=B`
      // 时 ui.entry 停在 A：地址栏已是 B、画面还是 A，要手动刷新才对齐（任务 #86）。
      if (from.view !== prev || (from.entry && from.entry !== uiRef.current?.entry)) {
        patchUi({ view: from.view, ...(from.entry ? { entry: from.entry } : {}) });
      }
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [patchUi, uiRef]);

  /** 打开一条条目（侧栏树共用）：路由 + ui.entry 一起走，focus 清空。
   *  走 requestNavigate：条目页有未保存草稿时可先保存/取消。 */
  const openEntry = useCallback((eid: string) => {
    if (eid === ui.entry && currentId === ENTRY_VIEW_ID) return;
    requestNavigate(() => {
      patchUi({ view: ENTRY_VIEW_ID, entry: eid, focus: '' });
      window.location.hash = entryHash(eid);
    });
  }, [currentId, patchUi, ui.entry]);

  const go = useCallback((id: string) => {
    if (id === currentId) {
      // 已在附件页时再点「附件」：清掉 ?file 深链定位，回到完整列表。
      if (id === 'files' && window.location.hash.includes('?file=')) window.location.hash = '#/files';
      return;
    }
    requestNavigate(() => {
      patchUi({ view: id });
      window.location.hash = `#/${id}`;
    });
  }, [currentId, patchUi]);

  const refreshAll = useCallback(() => {
    void reload();
    window.dispatchEvent(new Event(REFRESH_EVENT));
  }, [reload]);

  // 当前条目的祖先链（面包屑用）；数据直接来自 bootstrap.tree。
  const tree = useMemo(() => boot?.tree || [], [boot]);
  const entryPath = useMemo(() => {
    if (!ui.entry) return [] as Array<{ id: string; title: string }>;
    const byId = new Map(tree.map((n) => [n.id, n]));
    const out: Array<{ id: string; title: string }> = [];
    let cur = byId.get(ui.entry);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.unshift({ id: cur.id, title: cur.title });
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return out;
  }, [tree, ui.entry]);

  // 条目导航只走左侧目录树（#113：视图内不再重复一份条目列表）。
  const sidebarCollapsed = sbState !== 'expanded';

  const crumbs = useMemo(() => {
    if (!current) return [];
    const items: Array<{ key: string; title: ReactNode }> = [];
    if (current.id === ENTRY_VIEW_ID) {
      if (entryPath.length) {
        for (const p of entryPath.slice(0, -1)) {
          items.push({
            key: `p:${p.id}`,
            title: (
              <a className="crumb crumb-link" onClick={(e) => { e.preventDefault(); openEntry(p.id); }}>
                {p.title}
              </a>
            ),
          });
        }
        items.push({ key: 'entry', title: <span className="crumb crumb-entry">{entryPath[entryPath.length - 1].title}</span> });
      } else {
        items.push({ key: 'entries', title: <a className="crumb crumb-link" onClick={(e) => { e.preventDefault(); go(ENTRY_VIEW_ID); }}>条目</a> });
      }
    } else {
      items.push({ key: 'view', title: <span className="crumb">{current.title}</span> });
    }
    return items;
  }, [current, entryPath, go, openEntry]);

  // 新建条目 = 直接落一条空标题草稿并打开：不再先弹窗问名字/模板，
  // 把「写一条」的成本压到一次点击；默认呈现方式读设置 defaultViewMode。
  const openAddEntry = useCallback((parent: string | null, namespaceId?: string) => {
    if (createBusy || createPending.current) return;
    // 先占住按钮态（连点不会建两条），被守卫取消/保存失败时再放开。
    createPending.current = true;
    setCreateBusy(true);
    const release = () => { createPending.current = false; setCreateBusy(false); };
    requestNavigate(() => {
      void (async () => {
        try {
          const mode = boot?.settings?.defaultViewMode === 'doc' ? 'doc' : 'card';
          const body: { parent?: string; namespaces?: string[]; title: string; draft: boolean; 'view-mode': string } = {
            title: '', draft: true, 'view-mode': mode,
          };
          if (parent) body.parent = parent;
          // #99：命名空间不再是唯一归属——新条目默认落在默认空间（隐式全集），
          // 聚焦的是自定义空间时**同时**加入那个空间；默认空间无需再传（恒含）。
          if (namespaceId && namespaceId !== DEFAULT_NAMESPACE_ID) body.namespaces = [namespaceId];
          const created = await api<{ id: string; title: string; parent?: string | null }>('/api/entries', { method: 'POST', body });
          patchUi({ view: ENTRY_VIEW_ID, entry: created.id, focus: '' });
          window.location.hash = entryHash(created.id);
          toast('已新建草稿：输入标题即可');
          await reload();
        } catch (e) {
          toast((e as Error)?.message || String(e), 'bad');
        } finally {
          release();
        }
      })();
    }, release);
  }, [boot, createBusy, patchUi, reload, toast]);

  // #67：侧栏右键「删除条目」——文件夹语义，删一条会带走整棵子树，必须先确认。
  const removeEntryById = useCallback(async (id: string, title: string) => {
    const ok = await dialog({
      message: `删除条目「${title}」？删除不可恢复（没有自动快照）；有子条目会连整棵子树一起删。`,
      danger: true,
      confirmText: '删除',
    });
    if (!ok) return;
    const r = await api<{ removed?: { entries?: number } }>(`/api/entries/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const n = Number(r?.removed?.entries) || 1;
    toast(n > 1 ? `已删除「${title}」（含 ${n - 1} 条子条目）` : `已删除「${title}」`);
    if (ui.entry === id) {
      patchUi({ entry: '' });
      window.location.hash = `#/${ENTRY_VIEW_ID}`;
    }
    await reload();
  }, [dialog, toast, reload, patchUi, ui.entry]);

  const moveEntry = useCallback(async (id: string, parent: string | null, before?: string, after?: string) => {
    const body: { parent: string; before?: string; after?: string } = { parent: parent || 'root' };
    if (before) body.before = before;
    if (after) body.after = after;
    await api(`/api/entries/${encodeURIComponent(id)}/move`, { method: 'POST', body });
    await reload();
  }, [reload]);

  return (
    <ConfigProvider theme={ANTD_THEME}>
      <div className="app">
        {/* 侧栏三态（#33）：aside 常挂，expanded / collapsed / hidden 只翻 display，不重挂树 DOM。 */}
        <AppSidebar
          boot={boot}
          nav={nav}
          currentId={currentId}
          entryId={ui.entry}
          tree={tree}
          sbState={sbState}
          floatOpen={sbFloatOpen}
          onSbState={setSbState}
          onFloatOpen={setSbFloat}
          onGo={go}
          onAddEntry={openAddEntry}
          onMoveEntry={moveEntry}
          onRemoveEntry={removeEntryById}
          onOpenEntry={(eid, focus) => {
            if (eid === ui.entry && currentId === ENTRY_VIEW_ID) {
              if (focus) patchUi({ focus });
              return;
            }
            if (focus) {
              requestNavigate(() => {
                patchUi({ view: ENTRY_VIEW_ID, entry: eid, focus });
                window.location.hash = entryHash(eid);
              });
            } else {
              openEntry(eid);
            }
          }}
        />

        {/* 任务 #71：顶栏插槽的持有者（值 = 顶栏里那个空 span）。Provider 不产生 DOM 节点，
            侧栏与主区的 flex 布局不受影响。 */}
        <TopbarSlotContext.Provider value={topbarSlot}>
          <div className="main">
            <div className="crumbs">
              {crumbs.length ? (
                <Breadcrumb items={crumbs} />
              ) : <span className="crumb muted">正在装载…</span>}
              <span className="grow" />
              {/* 任务 #71：条目页动作组的落点（完整度 / 大纲 / 打码 / 更多）。
                  放在「刷新数据」左边——主区右上角这一组整体上移一行到顶栏。 */}
              <span className="crumbs-slot" ref={slotRef} />
              {/* 任务 #79（第 7 轮，落地第 6 轮原型 C「全无框」）：刷新键与动作组里的
                  图标钮同规格——裸图标、无边框、透明底、22×22。
                  位置不动（它在所有页面都在，搬进条目页的动作组会让非条目页失去刷新入口）。
                  btn 类保留：tests/web-entry-head.mjs 断言顶栏里还有 .btn。 */}
              <button className="btn small ghost icon-btn topbar-act" onClick={refreshAll} title="刷新数据" aria-label="刷新数据">
                <ReloadOutlined />
              </button>
            </div>

            <main className="body">
              {bootError ? (
                <div className="pad stack">
                  <div className="bad"><strong>读不到后端上下文</strong></div>
                  <pre className="block">{bootError}</pre>
                  <div className="hint">确认 nx-sk serve 正在运行；或点右上角「刷新数据」重试。</div>
                </div>
              ) : null}
              {!bootError && !booted ? <div className="pad muted">正在装载…</div> : null}
              {!bootError && booted && current ? (
                <ErrorBoundary key={current.id}>
                  <Suspense fallback={<div className="pad muted">加载中…</div>}>
                    {current.id === ENTRY_VIEW_ID
                      ? <EntriesPane view={current} sidebarCollapsed={sidebarCollapsed} onCreateEntry={() => openAddEntry(null)} />
                      : <ToolPane view={current} />}
                  </Suspense>
                </ErrorBoundary>
              ) : null}
            </main>
          </div>
        </TopbarSlotContext.Provider>
      </div>

      <Toasts />
      <DialogHost />
    </ConfigProvider>
  );
}

/** 条目视图的动态挂载点：把侧栏状态与新建入口传进去。 */
function EntriesPane({ view, sidebarCollapsed, onCreateEntry }: { view: CurrentView; sidebarCollapsed: boolean; onCreateEntry: () => void }) {
  const Component = view.component;
  if (!Component) return null;
  return <Component sidebarCollapsed={sidebarCollapsed} onCreateEntry={onCreateEntry} />;
}

/** 工具页的动态挂载点。 */
function ToolPane({ view }: { view: CurrentView }) {
  const Component = view.component;
  if (!Component) return null;
  return <Component />;
}