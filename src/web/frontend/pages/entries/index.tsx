import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore, REFRESH_EVENT, useSaveShortcut } from '../../store.tsx';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { copyText, entryRefText, ENTRY_VIEW_ID, entryHash, PEEK_ROUTE_EVENT, parseEntryRoute, syncPeekHash } from '../../util/entryRef.ts';
import { NAVIGATE_REQUEST, requestNavigate } from '../../util/navigateGuard.ts';
import type { NavigateRequestDetail } from '../../util/navigateGuard.ts';
import { displayTitle } from '../../components/blockShell/BlockShell.tsx';
import type { ViewProps } from '../../route/registry.ts';
import { useFieldActions } from './useFieldActions.ts';
import { capsOf, fieldMenuExtrasOf } from '../../components/fields/index.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import EntryDetailColumn from './EntryDetailColumn.tsx';
import EntryTopActions from './EntryTopActions.tsx';
import AddFieldModal from './AddFieldModal.tsx';
import DetachedFieldsModal from './DetachedFieldsModal.tsx';
import GroupFieldsModal, { type GroupFieldOption } from './GroupFieldsModal.tsx';
import TagEditorModal from './TagEditorModal.tsx';
import FieldModals from './FieldModals.tsx';
import EntryOutlineRail, { loadRailCollapsed, saveRailCollapsed } from './EntryOutlineRail.tsx';
import { entryMenuItems } from './entryMenu.ts';
import { syncEntryHash } from './viewTypes.ts';
import { useEntrySave } from './useEntrySave.ts';
import { useEntryBoardDerived } from './useEntryBoardDerived.ts';
import { useEntryBlockOps } from './useEntryBlockOps.ts';
import { mergePendingAdds } from './optimisticBlocks.ts';
import { jumpToBlock as jumpToBlockImpl } from './blockJump.ts';
import { useFileDragMask } from './useFileDragMask.ts';
import { removeFieldWithUndo } from './removeField.ts';
import { fieldRefClipboard, fieldScenarioArgs, fieldScenarioClipboard } from './copyFieldRef.ts';
import { buildFieldScenarioPrompt, isDshEmbedded, sendPromptToDsh } from '../../util/dshBridge.ts';
import { toggleEntryNamespace, withNamespaceId } from './useNamespaceMembers.ts';
import type { CanvasLayout } from '../../../../shared/model.ts';
import EntryCanvasView from './EntryCanvasView.tsx';
import { normalizeViewMode, useCanvasSelection, useEntryViewMode } from './useEntryViewMode.ts';
import type { Draft, EntryDetail } from './viewTypes.ts';

/**
 * 条目视图：左侧条目列表 + 右侧条目详情。
 * v15：没有「条目模板」这一层——所有字段结构都来自条目自己。
 */
export default function EntryView({ sidebarCollapsed = false, onCreateEntry }: ViewProps) {
  const { ui, boot, patchUi, toast, guard, dialog, reload } = useStore();
  const [list, setList] = useState<SerializedEntry[]>([]);
  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // 结构操作（加块 / 拖块 / 转类型）会重读整条；重读不能把用户没保存的输入冲掉。
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const [af, setAf] = useState<{ name: string; type: string; group: string; value: string } | null>(null);
  const [afBusy, setAfBusy] = useState(false);
  /** 新建分组后弹「选字段」窗；`beforeKey` = 点的是哪个字段左侧的虚线（null = 末尾）。 */
  const [groupModal, setGroupModal] = useState<{ groupKey: string; beforeKey: string | null } | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [tagEdit, setTagEdit] = useState<{ tags: string[] } | null>(null);
  const [tagBusy, setTagBusy] = useState(false);
  const [fieldView, setFieldView] = useState<{ def: FieldDef } | null>(null);
  const [fieldEdit, setFieldEdit] = useState<{ def: FieldDef } | null>(null);
  const [fieldHistory, setFieldHistory] = useState<{ def: FieldDef } | null>(null);
  const [entryHistoryOpen, setEntryHistoryOpen] = useState(false);
  const [detachedOpen, setDetachedOpen] = useState(false);
  const [dragDepth, setDragDepth] = useState(0);
  const mask = !!ui.mask;
  // 右栏（大纲 / 属性）是视图偏好：折叠状态落 localStorage，不进 ui 选择、不进数据。
  const [railCollapsed, setRailCollapsed] = useState(loadRailCollapsed);
  // 用户评审 N03：右栏的「只看空」筛选上提到页面——正文里空 source 要跟着它展开成可写形态。
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  // 任务 #71：条目页的动作组（完整度 / 大纲 / 打码 / 更多）搬进 App 顶栏，
  // 单独一个组件（EntryTopActions.tsx），用顶栏插槽 portal 过去。
  const toggleRail = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      saveRailCollapsed(next);
      return next;
    });
  }, []);
  const entryRef = useRef(ui.entry);
  entryRef.current = ui.entry;
  // 任务 #87：画布视图与块视图共享当前选中块（双向定位）+ 画布布局回写。
  const { canvasSelected, setCanvasSelected } = useCanvasSelection();

  const loadEntry = useCallback(async (id: string, preserve = false) => {
    if (!id) {
      setDetail(null);
      setDraft(null);
      return null;
    }
    const one = await api<EntryDetail>(`/api/entries/${encodeURIComponent(id)}${mask ? '?mask=1' : ''}`);
    setDetail(one);
    // 保住草稿时**不要再 setDraft**：这一拍可能刚有 setDraft(fn) 排队（比如面板刚写回
    // 一个字段就立刻提交），此时 draftRef 还是上一帧的副本，拿它覆盖会把刚写的改动冲掉
    // （任务 #114 实测：命令入袋后 UI 不显示、库里却有）。不动它，排队的更新自然会生效。
    if (preserve && draftRef.current?.id === one.id) return one;
    setDraft({ id: one.id, title: one.title, desc: one.desc || '', values: { ...one.values } });
    return one;
  }, [mask]);

  const load = useCallback(async (keepId?: string) => {
    setBusy(true);
    setErr(null);
    try {
      const d = await api<{ entries: SerializedEntry[] }>(`/api/entries${mask ? '?mask=1' : ''}`);
      setList(d.entries);
      const wanted = keepId || entryRef.current || d.entries[0]?.id || '';
      if (wanted) {
        await loadEntry(wanted, !!keepId);
        if (wanted !== entryRef.current) patchUi({ entry: wanted });
      } else {
        setDetail(null);
        setDraft(null);
      }
    } catch (e) {
      setErr((e as Error).message);
      setList([]);
      setDetail(null);
      setDraft(null);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mask, loadEntry]);

  useEffect(() => { void load(); }, [load]);
  // 侧栏点击换条目：ui.entry 变了就重读这一条。
  useEffect(() => {
    if (!ui.entry || draft?.id === ui.entry) return;
    void loadEntry(ui.entry);
  }, [ui.entry, draft?.id, loadEntry]);

  // 服务端确认过的条目（任务 #217：乐观加块叠在它上面，见 optimisticBlocks.ts）。
  const detailRef = useRef<EntryDetail | null>(null);
  detailRef.current = detail;
  const entryIdOf = useCallback(() => detailRef.current?.id || draftRef.current?.id || '', []);
  const getBaseDetail = useCallback(() => detailRef.current, []);
  // 结构块操作（加块 / 移动 / 改属性 / 转类型 / 删除）收在独立 hook：文档视图与卡片视图共用。
  // 加块是乐观的：返回的新块 key 立刻可用，落库在后台队列里按序完成。
  const {
    moveBlock, setBlock, removeBlock, convertBlock, addBlockAfter, pending, awaitPending,
  } = useEntryBlockOps({
    entryIdOf, load, guard, boot, getBase: getBaseDetail, setDraft, setDetail, patchUi, toast,
    mask,
  });
  // 画面用的条目 = 服务端确认条目 + 还没回来的乐观块（新块立刻可见、可打字）。
  const current = useMemo(
    () => (detail ? mergePendingAdds(detail, pending) : null),
    [detail, pending],
  );
  // 任务 #88：视图模式（卡片 / 文档 / 画布）。
  //   · 服务端真值 = 条目数据里的 view_mode；
  //   · 画面上的呈现 = 乐观态优先（点一下先换画面，落盘在后台）。
  // 这个 hook 必须排在 useEntryBoardDerived **之前**：结构树「按哪种呈现拍平」要跟着
  // 画面上的呈现走，切视图的那一瞬就得画出对的树（不能等服务端回话）。
  const serverViewMode = normalizeViewMode(current?.viewMode);
  const { viewMode, setViewMode } = useEntryViewMode({
    viewMode: serverViewMode,
    entryId: current?.id || draft?.id || '',
    guard,
  });
  // 任务 #217：文档模式**默认直接保存**（不看设置项——Notion 式即时落盘，不常驻「未保存」提示）；
  // 卡片 / 画布沿用设置项 autoSaveFields（默认关）。自动保存成功静默、失败才出提示条。
  const autoSave = viewMode === 'doc' || boot?.settings?.autoSaveFields === true;
  const refreshAfterSave = useCallback(async (id: string) => {
    await loadEntry(id, true);
    await reload();
  }, [loadEntry, reload]);
  // 保存链（脏值 → 保存体 → 手动/自动保存 / 字段回写）单独一个模块：见 useEntrySave.ts。
  // 三条路径共用同一份算法与同一道闸门（任务 #110：刚存过的那份不再存第二遍）。
  const { dirty, save, saveSilent, commitField, cancelAutoSave, saveError } = useEntrySave({
    draft,
    current,
    autoSave,
    refresh: refreshAfterSave,
    awaitPending,
    toast,
    guard,
  });
  // 任务 #146：Ctrl/⌘+S 触发内置保存，与顶栏「保存」按钮同一条链（含「没有改动」提示与并发合并）。
  useSaveShortcut(save);
  // 外部刷新（REFRESH_EVENT：全局刷新按钮 / DSH 面板轮询 `nx-sk:dsh:refresh`）：
  // 草稿干净 → 整条重读；有未保存改动 → 只合入**不脏**的字段，保住用户正在改的内容
  // （后台 agent 回写 source 状态时，正开着资料袋也能看到「已执行」而不会冲掉别的草稿）。
  const entryDirtyRef = useRef(dirty);
  entryDirtyRef.current = dirty;
  const refreshFromServer = useCallback(async () => {
    const wanted = draftRef.current?.id || entryRef.current || '';
    const d = entryDirtyRef.current;
    if (!wanted || !d || d.count === 0) { await load(); return; }
    try {
      const one = await api<EntryDetail>(`/api/entries/${encodeURIComponent(wanted)}${mask ? '?mask=1' : ''}`);
      setDetail(one);
      setDraft((prev) => {
        if (!prev || prev.id !== one.id) return prev;
        const dirtyKeys = new Set(Object.keys(entryDirtyRef.current.set));
        const values: Record<string, unknown> = { ...prev.values };
        for (const f of one.entryFields || []) {
          if (!dirtyKeys.has(f.key)) values[f.key] = one.values[f.key];
        }
        return {
          ...prev,
          title: entryDirtyRef.current.titleChanged ? prev.title : one.title,
          desc: entryDirtyRef.current.descChanged ? prev.desc : (one.desc || ''),
          values,
        };
      });
    } catch { /* 刷新失败不打断编辑 */ }
  }, [load, mask]);
  useEffect(() => {
    const onRefresh = () => { void refreshFromServer(); };
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, [refreshFromServer]);
  // 侧栏全局搜索 / doc 续块写入 ui.focus：滚到目标块并（doc）把光标放进去。
  // 续块后必须能直接继续打字，否则每加一块都要再点一次。
  const focusKey = String(ui.focus || '');
  useEffect(() => {
    if (!focusKey || !draft) return undefined;
    const timer = setTimeout(() => {
      const attr = focusKey.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const el = document.querySelector(`[data-block="${attr}"]`);
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('blk-focus');
        const input = el.querySelector<HTMLElement>('input, textarea, select');
        if (input && !el.querySelector('input:focus, textarea:focus, select:focus')) {
          input.focus({ preventScroll: true });
        }
        setTimeout(() => el.classList.remove('blk-focus'), 1600);
      }
      patchUi({ focus: '' });
    }, 160);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, draft?.id]);
  // 结构树 / 字段定义 / 类型清单都是纯派生：抽到 useEntryBoardDerived（同目录），
  // 页面只留草稿、保存、导航这些真正有状态的逻辑。
  const {
    structure, renderStructure, fieldDefs, groupOptions,
    addTypes, addableTypes, convertTypes, skippedExcluded,
  } = useEntryBoardDerived(current, boot, viewMode);

  // Peek 深链校验：只让「当前条目里存在、且登记了 Peek 子页」的字段保持 ?peek=；
  // 字段已被删 / 类型没有 Peek 子页时把陈旧参数清掉（不然刷新后地址一直挂着死参数）。
  // 监听 hashchange / peek 路由事件：同页内改地址或切换条目时也要校验，不能只在挂载时跑一次。
  useEffect(() => {
    const cur = current;
    if (!cur?.id) return undefined;
    const validate = () => {
      const route = parseEntryRoute(window.location.hash || '');
      if (!route.peek || route.entry !== cur.id) return;
      const node = (cur.structure || []).find((n) => n.key === route.peek);
      const def = fieldDefs.find((f) => String(f.key) === route.peek);
      const type = String(def?.type ?? node?.type ?? '');
      // 文档代码块（text 字段 + docStyle=code）在文档视图里也是按钮 → Peek，深链同样放行。
      const docCode = (def as { docStyle?: string } | undefined)?.docStyle === 'code';
      if (!node || !(capsOf(type).peek || docCode)) syncPeekHash(cur.id, null);
    };
    validate();
    window.addEventListener('hashchange', validate);
    window.addEventListener(PEEK_ROUTE_EVENT, validate);
    return () => {
      window.removeEventListener('hashchange', validate);
      window.removeEventListener(PEEK_ROUTE_EVENT, validate);
    };
  }, [current, fieldDefs]);

  /** 大纲点击：滚到对应块并聚焦（实现见 ./blockJump.ts：折叠容器里先展开再跳）。 */
  const jumpToBlock = useCallback((key: string) => {
    const entryId = current?.id || draft?.id || '';
    jumpToBlockImpl({
      key, structure, entryId,
      expand: async (groupKey) => {
        await api(`/api/entries/${encodeURIComponent(entryId)}/blocks/${encodeURIComponent(groupKey)}`, {
          method: 'PATCH', body: { collapsed: false },
        });
      },
      reload: () => (entryId ? load(entryId) : Promise.resolve(null)),
    });
  }, [structure, current?.id, draft?.id, load]);

  const commitTitle = guard(async () => {
    const id = current?.id;
    const title = String(draft?.title ?? '').trim();
    if (!id || !draft || !title || title === current?.title) return;
    await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { title } });
    setDetail((d) => (d ? { ...d, title } : d));
    await reload();
  });
  const doCloneEntry = guard(async () => {
    const id = entryIdOf();
    if (!id) return;
    const created = await api<{ id: string }>('/api/entries', {
      method: 'POST',
      body: { from: id, title: `${draft?.title || current?.title || '未命名'} 副本`, 'view-mode': viewMode },
    });
    toast('已复制结构为新条目');
    patchUi({ view: ENTRY_VIEW_ID, entry: created.id, focus: '' });
    window.location.hash = entryHash(created.id);
    await load(created.id);
    await reload();
  });
  // 复制会切走当前条目：先过导航守卫，避免悄悄丢草稿；pending ref 挡住极端连点。
  const clonePending = useRef(false);
  const cloneEntry = () => {
    if (clonePending.current) return;
    clonePending.current = true;
    const release = () => { clonePending.current = false; };
    requestNavigate(() => {
      void (async () => {
        try { await doCloneEntry(); } finally { release(); }
      })();
    }, release);
  };
  /** 放弃未保存改动：把草稿还原成服务端当前值（不能走 load(preserve=true)，那会保留草稿）。 */
  const discardChanges = () => {
    if (!current) return;
    cancelAutoSave();
    setDraft({ id: current.id, title: current.title, desc: current.desc || '', values: { ...current.values } });
  };  /**
   * 点某个字段左侧的虚线：在它**前面**新建一个空分组（标题「未命名」），然后弹「选字段」窗。
   * 不把剩下的字段整包收进去——勾几个挪几个，一个都不勾就是空分组。
   */
  const createGroup = guard(async (beforeKey: string | null) => {
    const id = entryIdOf();
    if (!id) return;
    // 容器 key 是结构标识，可由面板给（服务端允许）；字段 key 才必须系统生成。
    const groupKey = `grp_${(globalThis.crypto?.randomUUID?.() || Date.now().toString(36)).slice(0, 12)}`;
    const body: Record<string, unknown> = { key: groupKey, kind: 'container', layout: 'stack', title: '未命名', name: '未命名' };
    if (beforeKey) body.before = beforeKey;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks`, { method: 'POST', body });
    await load(id);
    setGroupModal({ groupKey, beforeKey });
  });

  /** 悬浮某个已有分组 → 点「+ 字段」：同一个弹窗，字段挪进这个分组。 */
  const pickGroupFields = (groupKey: string) => setGroupModal({ groupKey, beforeKey: null });

  /** 弹窗里选中的字段：逐个 move 进这个分组（只改结构，不碰值）。 */
  const submitGroupFields = guard(async (keys: string[]) => {
    if (!groupModal || !draft) return;
    const id = entryIdOf();
    if (!id) return;
    setGroupBusy(true);
    try {
      for (const key of keys) {
        await api(`/api/entries/${encodeURIComponent(id)}/blocks/move`, {
          method: 'POST',
          body: { key, to: groupModal.groupKey },
        });
      }
      await load(id);
      toast(keys.length ? `已把 ${keys.length} 个字段移入分组` : '已新建空分组');
      setGroupModal(null);
    } finally {
      setGroupBusy(false);
    }
  });

  /**
   * 弹窗里的可选项：当前条目所有字段块，**除了已经在这个分组里的**。
   * 「往组里加字段」不该把组里已有的字段再列一遍——勾它一次 = 一次 `move` 到同组，
   * 结果是把它挪到组尾（静默重排，用户只是想加字段）。
   */
  const groupFieldOptions = useMemo<GroupFieldOption[]>(() => {
    if (!groupModal) return [];
    const titleOf = (key: string | null) => {
      if (!key) return null;
      const n = structure.find((x) => x.key === key);
      // 标题不拿 key 兜底（与壳同一条纪律）：空标题的行容器别在弹窗里漏出 col1。
      return n ? displayTitle(n) : null;
    };
    return structure
      .filter((n) => n.kind === 'field' && n.key !== groupModal.groupKey && (n.parent ?? null) !== groupModal.groupKey)
      .map((n) => ({ key: n.key, label: String(n.label || n.key), fromTitle: titleOf(n.parent ?? null) }));
  }, [groupModal, structure]);
  const groupModalTitle = useMemo(() => {
    if (!groupModal) return '未命名';
    const n = structure.find((x) => x.key === groupModal.groupKey);
    return n ? displayTitle(n) : '未命名';
  }, [groupModal, structure]);

  const patchField = useCallback((key: string, value: unknown) => setDraft((d) => (d ? { ...d, values: { ...d.values, [key]: value } } : d)), []);

  // 引用格子 / 深链跳转前先过守卫：当前条目有未保存改动时，先落盘再离开。
  // 栏内字段 locator（目标就是本条目）不会触发 requestNavigate，因此不会打扰。
  // 任务 #217：自动保存开着（文档模式恒开）→ 不弹「未保存」确认框，静默落盘成功就直接走
  // （Notion 式）；失败才留在原页并显示失败提示条。手动模式仍弹原确认框。
  const saveRef = useRef(save);
  saveRef.current = save;
  const saveSilentRef = useRef(saveSilent);
  saveSilentRef.current = saveSilent;
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;
  // 监听器常驻：脏值在事件发生的那一刻再读，避免「刚输入就点导航」时 effect 还没挂上。
  const dirtyRef = useRef(dirty.count);
  dirtyRef.current = dirty.count;
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const count = dirtyRef.current;
      if (!count) return;
      const ev = e as CustomEvent<NavigateRequestDetail>;
      ev.preventDefault();
      void (async () => {
        if (autoSaveRef.current) {
          const saved = await saveSilentRef.current();
          if (saved) ev.detail.run(); else ev.detail.cancel?.();
          return;
        }
        const go = await dialog({
          message: `当前条目有 ${count} 处改动未保存，要保存后再打开吗？`,
          detail: '选择「保存并打开」会先落盘再跳转；选择「取消」留在本页，可手动「放弃改动」。',
          confirmText: '保存并打开',
          cancelText: '取消',
        });
        if (!go) { ev.detail.cancel?.(); return; }
        const saved = await saveRef.current();
        if (saved) ev.detail.run(); else ev.detail.cancel?.();
      })();
    };
    window.addEventListener(NAVIGATE_REQUEST, onNavigate);
    return () => window.removeEventListener(NAVIGATE_REQUEST, onNavigate);
  }, [dialog]);

  const saveTags = guard(async (tags: string[]) => {
    if (!tagEdit || !current) return;
    setTagBusy(true);
    try {
      await api(`/api/entries/${encodeURIComponent(current.id)}`, { method: 'PATCH', body: { tags } });
      setDetail((d) => (d ? { ...d, tags } : d));
      setList((l) => l.map((e) => (e.id === current.id ? { ...e, tags } : e)));
      toast('条目标签已保存');
      setTagEdit(null);
      await reload();
    } finally {
      setTagBusy(false);
    }
  });

  useEffect(() => {
    if (!dirty.count) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty.count]);

  const submitAddField = guard(async () => {
    if (!af || !draft) return;
    const name = af.name.trim();
    if (!name) { toast('填一下字段名称', 'bad'); return; }
    setAfBusy(true);
    try {
      // v16：key 由服务端生成（系统哈希），这里只给名称；归属容器要等拿到 key 再挪。
      const res = await api<{ addedField?: { key?: string } }>(`/api/entries/${encodeURIComponent(draft.id)}/fields`, {
        method: 'POST',
        body: { name, type: af.type || DEFAULT_FIELD_TYPE, value: af.value === '' ? undefined : af.value },
      });
      const key = String(res?.addedField?.key || '');
      if (af.group && key) {
        await api(`/api/entries/${encodeURIComponent(draft.id)}/blocks/move`, { method: 'POST', body: { key, to: af.group } });
      }
      toast(`已添加扩展字段 ${name}`);
      setAf(null);
      await load(draft.id);
      await reload();
    } finally {
      setAfBusy(false);
    }
  });

  const removeField = guard(async (key: string, def: FieldDef) => {
    if (!draft) return;
    const entryId = draft.id;
    // 任务 #107：可撤销的移除不弹确认、给「撤回」toast；扩展字段（连值一起删）才确认。
    // 逻辑在 removeField.ts（条目页行数预算），这里只提供上下文与「改完重读」。
    await removeFieldWithUndo({
      entryId, key, def, toast, dialog,
      after: async () => { await load(entryId); await reload(); },
    });
  });

  // 任务 #139：定位复制——把字段的定位 + 读命令复制到剪贴板（所有字段类型同一个动作）。
  // 文本怎么拼在 copyFieldRef.ts（页面只给上下文）；偏好决定要不要附带值的原文 JSON。
  const copyFieldRef = guard(async (_key: string, def: FieldDef) => {
    if (!draft) return;
    const text = fieldRefClipboard(def, {
      entryId: draft.id,
      entryTitle: draft.title || current?.title || '',
      draftValues: draft.values,
      savedValues: current?.values,
      settings: boot?.settings,
    });
    const direct = await copyText(text);
    toast(
      direct
        ? `已复制「${def.label || def.key}」的定位：贴给 AI 即可`
        : `已复制「${def.label || def.key}」的定位`,
      direct ? 'ok' : undefined,
    );
  });

  // 任务 #141：业务场景复制——定位 + 这个字段类型的操作 SOP / 内部处理口径
  // （source 的领取 SOP、dbdesign 的评论优先级…；没有专属实现的类型给通用写回口径）。
  const copyFieldScene = guard(async (_key: string, def: FieldDef) => {
    if (!draft) return;
    const text = fieldScenarioClipboard(def, {
      entryId: draft.id,
      entryTitle: draft.title || current?.title || '',
      draftValues: draft.values,
      savedValues: current?.values,
      settings: boot?.settings,
    });
    const direct = await copyText(text);
    toast(
      direct
        ? `已复制「${def.label || def.key}」的业务场景：贴给 AI 即可`
        : `已复制「${def.label || def.key}」的业务场景`,
      direct ? 'ok' : undefined,
    );
  });

  // 任务 #187：交给 DSH——所有有业务场景的字段（非密文）共用这一个动作（块头「⋯」菜单里），
  // 不按字段类型单独注册；同一 entryId 由 DSH 插件复用之前的会话，追加任务保持上下文连贯。
  const sendFieldSceneToDsh = guard(async (_key: string, def: FieldDef) => {
    if (!draft) return;
    const { ctx, opts } = fieldScenarioArgs(def, {
      entryId: draft.id,
      entryTitle: draft.title || current?.title || '',
      draftValues: draft.values,
      savedValues: current?.values,
      settings: boot?.settings,
    });
    const res = await sendPromptToDsh(buildFieldScenarioPrompt(ctx, opts), { entryId: draft.id });
    const label = def.label || def.key;
    if (res.ok) {
      toast(res.reused
        ? `已交给 DSH（复用该条目已有会话）处理「${label}」：完成后回到本页会自动刷新`
        : `已交给 DSH 处理「${label}」：完成后回到本页会自动刷新`, 'ok');
    } else {
      toast(`交给 DSH 失败：${res.error || '未知错误'}`, 'bad');
    }
  });

  // 字段动作表：稳定引用（见 useFieldActions.ts；引用一变每行 memo 都失效）。
  const fieldActions = useFieldActions({
    view: (_key: string, def: FieldDef) => setFieldView({ def }),
    copy: (key: string, def: FieldDef) => { void copyFieldRef(key, def); },
    scene: (key: string, def: FieldDef) => { void copyFieldScene(key, def); },
    dsh: (key: string, def: FieldDef) => { void sendFieldSceneToDsh(key, def); },
    history: (_key: string, def: FieldDef) => setFieldHistory({ def }),
    edit: (_key: string, def: FieldDef) => setFieldEdit({ def }),
    remove: (key: string, def: FieldDef) => { void removeField(key, def); },
    extra: (key: string, def: FieldDef) => fieldMenuExtrasOf({ type: String(def.type), key }),
  }, isDshEmbedded());

  const restoreField = guard(async (key: string, label: string) => {
    if (!draft) return;
    await api(`/api/entries/${encodeURIComponent(draft.id)}/fields/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      body: { restore: true },
    });
    toast(`已恢复「${label}」到本条目`);
    await load(draft.id);
    await reload();
  });

  const addEntry = () => onCreateEntry?.();

  const removeEntry = guard(async () => {
    if (!current) return;
    const ok = await dialog({
      message: `删除条目「${current.title}」？删除不可恢复；有子条目会连整棵子树一起删。`,
      danger: true,
      confirmText: '删除',
    });
    if (!ok) return;
    await api(`/api/entries/${encodeURIComponent(current.id)}`, { method: 'DELETE' });
    toast('已删除');
    patchUi({ entry: '' });
    syncEntryHash('');
    await load('');
    await reload();
  });

  const copyEntryRef = guard(async (entry: { id: string; title: string } | null) => {
    if (!entry) return;
    const text = entryRefText(entry);
    const direct = await copyText(text);
    toast(direct ? `已复制条目定位：${entry.title}（贴给 agent 即可）` : `已复制条目定位：${entry.title}`);
  });

  // 拖入文件时不再导入 ZIP：只提示（导出导入功能已随模板一起退役）。
  const { onDragEnter, onDragOver, onDragLeave, onDrop } = useFileDragMask(setDragDepth);

  // 任务 #151：条目「更多」按钮从条目头那条（干净时只剩一颗 ⋮ 的）空白顶栏收进页面工具栏，
  // 与右栏共用同一份动作清单（entryMenu.ts）——加动作不会只加在一边。
  const entryMenu = draft
    ? entryMenuItems({
        onCopyRef: () => { void copyEntryRef(current || draft); },
        onOpenHistory: () => setEntryHistoryOpen(true),
        onSetViewMode: (mode) => { void setViewMode(mode); },
        onCloneEntry: cloneEntry,
        onRemoveEntry: () => { void removeEntry(); },
        onOpenDetached: () => setDetachedOpen(true),
      }, {
        viewMode,
        detachedCount: current?.detachedFields?.length || 0,
      })
    : [];

  if (err) {
    return (
      <div className="pad stack">
        <div className="bad"><strong>条目读不到</strong></div>
        <pre className="block">{err}</pre>
        <div className="hint">确认 nx-sk serve 正在运行，或点右上角「刷新数据」重试。</div>
      </div>
    );
  }
  if (!busy && !detail && !list.length) {
    return (
      <div className="pad stack">
        <div className="card"><div className="pad muted">还没有条目。</div></div>
        <div><button className="btn" onClick={addEntry}>＋ 新建条目</button></div>
      </div>
    );
  }

  const inCanvas = viewMode === 'canvas';

  return (
    <div
      className={`template-wrap${inCanvas ? ' is-canvas' : ''}`}
      onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
    >
      {/* 任务 #71：原来的 48px sticky 条目头整行撤掉——它左边的「条目 · N 条」统计
          按主人批注删了，右边那组动作（完整度 / 大纲 / 打码 / 更多）整体上移一行到
          App 顶栏（见 EntryTopActions.tsx）。主区因此只剩顶栏一行头。 */}
      {draft ? (
        <EntryTopActions
          current={current}
          sidebarCollapsed={sidebarCollapsed}
          railCollapsed={railCollapsed}
          railHidden={inCanvas}
          mask={mask}
          entryMenu={entryMenu}
          onJump={jumpToBlock}
          onToggleRail={toggleRail}
          onToggleMask={() => patchUi({ mask: !mask })}
          onCreateEntry={addEntry}
        />
      ) : null}

      <div className="cols">
        {inCanvas ? (
          <EntryCanvasView
            detail={current} draft={draft} structure={structure} viewMode={viewMode}
            selectedKey={canvasSelected} onSelect={setCanvasSelected}
            onSetViewMode={(mode) => { void setViewMode(mode); }}
            onLayoutSaved={(canvas: CanvasLayout) => setDetail((d) => (d ? { ...d, canvas } : d))}
            onOpenBlock={(key) => { setCanvasSelected(key); void setViewMode('card'); setTimeout(() => { void jumpToBlock(key); }, 120); }}
            onReloadEntry={() => { void load(entryIdOf()); }}
          />
        ) : (
        <EntryDetailColumn
          draft={draft}
          current={current}
          dirtyCount={dirty.count}
          autoSave={autoSave}
          saveError={saveError}
          skippedExcluded={skippedExcluded}
          structure={structure}
          fieldDefs={fieldDefs}
          fieldActions={fieldActions}
          onSave={save}
          onDraftTitle={(title) => setDraft((d) => (d ? { ...d, title } : d))}
          onCommitTitle={commitTitle}
          onAddField={() => setAf({ name: '', type: DEFAULT_FIELD_TYPE, group: groupOptions[0]?.id || '', value: '' })}
          onPatchField={patchField}
          onMoveBlock={moveBlock}
          onSetBlock={setBlock}
          onRemoveBlock={removeBlock}
          onCreateGroup={createGroup}
          onPickGroupFields={pickGroupFields}
          boardNotice={current && !(current.structure && current.structure.length)
            ? '服务端没有下发结构树：面板连的是旧进程（重启 nx-sk serve 后会恢复容器与编排）'
            : undefined}
          viewMode={viewMode === 'doc' ? 'doc' : 'card'}
          onAddBlockAfter={addBlockAfter}
          addBlockTypes={addTypes}
          onConvertBlock={convertBlock}
          convertBlockTypes={convertTypes}
          onCommitField={commitField}
          onDiscard={discardChanges}
          onlyEmpty={!railCollapsed && onlyEmpty}
          files={current?.files}
          onEditDoc={() => { void setViewMode('doc'); }}
        />
        )}

        {/* 大纲是「正文的索引」：用 renderStructure——doc 模式里容器已被拍平，
            这样点每一行都能真的滚到块（列一个点不动的分组行就是死控件）。
            任务 #88：画布态下右栏整个不渲染——画布要占满内容区，右栏不许占画布面积；
            画布态的切换入口挪到画布工具条里的分段控件（见 EntryCanvasView）。 */}
        {railCollapsed || inCanvas ? null : (
          <EntryOutlineRail
            draft={draft}
            current={current}
            structure={renderStructure}
            fieldDefs={fieldDefs}
            viewMode={viewMode}
            onJump={jumpToBlock}
            onSetViewMode={(mode) => { void setViewMode(mode); }}
            onDraftDesc={(desc) => setDraft((d) => (d ? { ...d, desc } : d))}
            onEditTags={() => setTagEdit({ tags: current?.tags || [] })}
            namespaces={boot?.namespaces}
            onToggleNamespace={(id, member) => { void guard(async () => {
              if (!current) return;
              const name = await toggleEntryNamespace(current.id, id, member, boot);
              if (!name) return;
              setDetail((d) => (d ? { ...d, namespaceIds: withNamespaceId(d.namespaceIds, id, member) } : d));
              toast(member ? `已把条目加入命名空间「${name}」` : `已把条目移出命名空间「${name}」（条目仍在「默认」空间）`);
              await reload();
            })(); }}
            onOpenHistory={() => setEntryHistoryOpen(true)}
            onCopyRef={() => { void copyEntryRef(current || draft); }}
            onClose={toggleRail}
            menuItems={entryMenu}
            onlyEmpty={onlyEmpty}
            onOnlyEmptyChange={setOnlyEmpty}
          />
        )}
      </div>

      {dragDepth > 0 ? (
        <div className="drop-mask"><div>拖放文件请到对应条目的附件字段</div></div>
      ) : null}

      <FieldModals
        fieldView={fieldView}
        fieldEdit={fieldEdit}
        fieldHistory={fieldHistory}
        entryHistoryOpen={entryHistoryOpen}
        draft={draft}
        current={current}
        entryTitle={detail?.title || ''}
        onCloseView={() => setFieldView(null)}
        onCloseEdit={() => setFieldEdit(null)}
        onCloseHistory={() => setFieldHistory(null)}
        onCloseEntryHistory={() => setEntryHistoryOpen(false)}
        onSaved={async () => { if (draft) { await load(draft.id); await reload(); } }}
      />

      <DetachedFieldsModal
        open={detachedOpen}
        fields={current?.detachedFields || []}
        onClose={() => setDetachedOpen(false)}
        onRestore={(key, label) => { void restoreField(key, label); }}
      />

      <AddFieldModal
        af={af}
        afBusy={afBusy}
        entryTitle={detail?.title || ''}
        groups={groupOptions}
        fieldTypes={addableTypes}
        fieldTypeLabels={boot?.fieldTypeLabels}
        onChange={setAf}
        onClose={() => { if (!afBusy) setAf(null); }}
        onCancel={() => setAf(null)}
        onSubmit={submitAddField}
      />

      <TagEditorModal
        open={!!tagEdit}
        title="编辑条目标签"
        hint="标签是条目元数据，保存后立即生效，不会影响未保存的字段草稿。"
        initialTags={tagEdit?.tags || []}
        busy={tagBusy}
        onClose={() => { if (!tagBusy) setTagEdit(null); }}
        onSubmit={saveTags}
      />

      <GroupFieldsModal
        open={!!groupModal}
        groupTitle={groupModalTitle}
        options={groupFieldOptions}
        busy={groupBusy}
        onClose={() => { if (!groupBusy) setGroupModal(null); }}
        onSubmit={submitGroupFields}
      />
    </div>
  );
}
