import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { EyeInvisibleOutlined, EyeOutlined, MenuOutlined } from '@ant-design/icons';
import { api } from '../../api/client.ts';
import { useStore, REFRESH_EVENT } from '../../store.tsx';
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { SerializedEntry } from '../../../../shared/model.ts';
import { copyText, entryRefText, ENTRY_VIEW_ID, entryHash } from '../../util/entryRef.ts';
import { NAVIGATE_REQUEST, requestNavigate } from '../../util/navigateGuard.ts';
import type { NavigateRequestDetail } from '../../util/navigateGuard.ts';
import type { BlockMove } from '../../components/blockBoard/index.tsx';
import { displayTitle } from '../../components/blockShell/BlockShell.tsx';
import type { ViewProps } from '../../route/registry.ts';
import { Tag } from '../../components/ui/index.tsx';
import { capsOf } from '../../components/fields/index.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import EntryListColumn from './EntryListColumn.tsx';
import EntryDetailColumn from './EntryDetailColumn.tsx';
import AddFieldModal from './AddFieldModal.tsx';
import GroupFieldsModal, { type GroupFieldOption } from './GroupFieldsModal.tsx';
import TagEditorModal from './TagEditorModal.tsx';
import FieldModals from './FieldModals.tsx';
import EntryOutlineRail, { loadRailCollapsed, saveRailCollapsed } from './EntryOutlineRail.tsx';
import { entryMenuItems } from './entryMenu.ts';
import { norm, syncEntryHash } from './viewTypes.ts';
import { useEntryBoardDerived } from './useEntryBoardDerived.ts';
import { jumpToBlock as jumpToBlockImpl } from './blockJump.ts';
import { useFileDragMask } from './useFileDragMask.ts';
import { removeFieldWithUndo } from './removeField.ts';
import type { Draft, EntryDetail } from './viewTypes.ts';

/**
 * 条目视图：左侧条目列表 + 右侧条目详情。
 * v15：没有「条目模板」这一层——所有字段结构都来自条目自己。
 */
export default function EntryView({ listHidden = false, sidebarCollapsed = false, onCreateEntry }: ViewProps) {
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
  const [dragDepth, setDragDepth] = useState(0);
  const mask = !!ui.mask;
  // 右栏（大纲 / 属性）是视图偏好：折叠状态落 localStorage，不进 ui 选择、不进数据。
  const [railCollapsed, setRailCollapsed] = useState(loadRailCollapsed);
  const toggleRail = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      saveRailCollapsed(next);
      return next;
    });
  }, []);
  // —— 左右栏拖宽 ——
  const colsRef = useRef<HTMLDivElement>(null);
  const listWRef = useRef(Number(ui.listW) || 300);
  const [listW, setListW] = useState(listWRef.current);
  const [draggingCol, setDraggingCol] = useState(false);
  const startColDrag = (e: ReactMouseEvent) => { e.preventDefault(); setDraggingCol(true); };
  useEffect(() => {
    if (!draggingCol) return undefined;
    const move = (ev: MouseEvent) => {
      const rect = colsRef.current?.getBoundingClientRect();
      if (!rect) return;
      const w = Math.round(Math.min(560, Math.max(240, ev.clientX - rect.left)));
      listWRef.current = w;
      setListW(w);
    };
    const up = () => setDraggingCol(false);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.classList.add('col-resizing');
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
      if (listWRef.current !== (Number(ui.listW) || 300)) patchUi({ listW: listWRef.current });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingCol]);
  const resetColDrag = () => {
    listWRef.current = 300;
    setListW(300);
    patchUi({ listW: 300 });
  };

  const entryRef = useRef(ui.entry);
  entryRef.current = ui.entry;

  const loadEntry = useCallback(async (id: string, preserve = false) => {
    if (!id) {
      setDetail(null);
      setDraft(null);
      return null;
    }
    const one = await api<EntryDetail>(`/api/entries/${encodeURIComponent(id)}${mask ? '?mask=1' : ''}`);
    setDetail(one);
    const prev = preserve ? draftRef.current : null;
    setDraft(prev && prev.id === one.id
      ? { ...prev, values: { ...prev.values } }
      : { id: one.id, title: one.title, desc: one.desc || '', values: { ...one.values } });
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
  useEffect(() => {
    const onRefresh = () => { void load(); };
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, [load]);
  // 侧栏点击换条目：ui.entry 变了就重读这一条。
  useEffect(() => {
    if (!ui.entry || draft?.id === ui.entry) return;
    void loadEntry(ui.entry);
  }, [ui.entry, draft?.id, loadEntry]);

  const current = detail;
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
    structure, renderStructure, fieldDefs, listCountDefs, groupOptions,
    addTypes, addableTypes, convertTypes, skippedExcluded,
  } = useEntryBoardDerived(current, boot);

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

  const entryIdOf = () => current?.id || draft?.id || '';
  const moveBlock = guard(async (key: string, target: BlockMove) => {
    const id = entryIdOf();
    if (!id) return;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/move`, {
      method: 'POST',
      body: { key, to: target.to ?? 'root', before: target.before ?? '', side: target.side },
    });
    await load(id);
  });
  const setBlock = guard(async (key: string, patch: { collapsed?: boolean; title?: string; ratios?: number[] }) => {
    const id = entryIdOf();
    if (!id) return;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'PATCH', body: patch });
    await load(id);
  });
  const removeBlock = guard(async (key: string) => {
    const id = entryIdOf();
    if (!id) return;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, { method: 'DELETE' });
    await load(id);
  });
  /** doc：把空块转成另一种字段类型（只换 type/spec，不动 key 与值）。 */
  const convertBlock = guard(async (key: string, type: string) => {
    const id = entryIdOf();
    if (!id) return;
    await api(`/api/entries/${encodeURIComponent(id)}/blocks/${encodeURIComponent(key)}`, {
      method: 'PATCH', body: { type },
    });
    await load(id);
    toast('已转换块类型');
  });
  const setViewMode = guard(async () => {
    const id = entryIdOf();
    if (!id) return;
    const next = current?.viewMode === 'doc' ? 'card' : 'doc';
    await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { 'view-mode': next } });
    await load(id);
    await reload();
  });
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
      body: { from: id, title: `${draft?.title || current?.title || '未命名'} 副本`, 'view-mode': current?.viewMode || 'card' },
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
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
    setDraft({ id: current.id, title: current.title, desc: current.desc || '', values: { ...current.values } });
  };
  const addBlockAfter = guard(async (key: string | null, type: string = DEFAULT_FIELD_TYPE) => {
    const id = entryIdOf();
    if (!id) return;
    const node = key ? structure.find((n) => n.key === key) : null;
    const parent = node?.parent ?? null;
    const siblings = structure.filter((n) => n.parent === parent).sort((a, b) => a.sort - b.sort);
    const at = key ? siblings.findIndex((n) => n.key === key) : -1;
    const before = at >= 0 ? siblings[at + 1]?.key : undefined;
    const label = capsOf(type).plain ? '文本' : (boot?.fieldTypeLabels?.[type as keyof typeof boot.fieldTypeLabels] || type);
    // v16：字段 key 由服务端生成（哈希），面板不自己造；focus 用响应里的 added.key。
    const res = await api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(id)}/blocks`, {
      method: 'POST', body: { name: label, type, parent: parent ?? undefined, before },
    });
    await load(id);
    patchUi({ focus: String(res?.added?.key || '') });
  });
  const addPreset = guard(async (kind: 'quad' | 'stack') => {
    const id = entryIdOf();
    if (!id) return;
    const post = (body: Record<string, unknown>) => api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(id)}/blocks`, { method: 'POST', body });
    if (kind === 'stack') {
      await post({ kind: 'container', layout: 'stack', title: '小节', name: '小节' });
    } else {
      const row = await post({ kind: 'container', layout: 'row', title: '', name: '' });
      const rowKey = String(row?.added?.key || '');
      const q1 = String((await post({ kind: 'container', parent: rowKey, title: '象限一', name: '象限一' }))?.added?.key || '');
      const q2 = String((await post({ kind: 'container', parent: rowKey, title: '象限二', name: '象限二' }))?.added?.key || '');
      for (const [parent, n] of [[q1, 1], [q1, 2], [q2, 3], [q2, 4]] as Array<[string, number]>) {
        await post({ name: `文本 ${n}`, type: DEFAULT_FIELD_TYPE, parent });
      }
    }
    await load(id);
    toast(kind === 'quad' ? '已插入四象限' : '已插入纵向小节');
  });

  /**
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
      // 标题不拿 key 兜底（与壳同一条纪律）：空标题的行容器别在弹窗里漏出 quad_x。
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

  const patchField = (key: string, value: unknown) => setDraft((d) => (d ? { ...d, values: { ...d.values, [key]: value } } : d));

  const defaultEntryId = String((boot?.settings as { defaultEntry?: unknown } | undefined)?.defaultEntry ?? '').trim();
  const toggleDefaultEntry = guard(async () => {
    const id = current?.id || draft?.id;
    if (!id) return;
    const next = defaultEntryId === id ? '' : id;
    await api('/api/settings', { method: 'PATCH', body: { set: { defaultEntry: next } } });
    toast(next ? '已设为默认条目（在顶部置顶）' : '已取消默认条目（置顶已解除）');
    await reload();
  });

  const dirty = useMemo(() => {
    if (!draft || !current) return { set: {} as Record<string, unknown>, titleChanged: false, descChanged: false, count: 0 };
    const set: Record<string, unknown> = {};
    const defs = current.entryFields?.length ? current.entryFields : [];
    for (const f of defs) {
      if (norm(current.values[f.key]) !== norm(draft.values[f.key])) set[f.key] = draft.values[f.key];
    }
    const titleChanged = draft.title !== current.title;
    const descChanged = draft.desc !== (current.desc || '');
    return { set, titleChanged, descChanged, count: Object.keys(set).length + (titleChanged ? 1 : 0) + (descChanged ? 1 : 0) };
  }, [draft, current]);

  const save = guard(async (): Promise<boolean> => {
    if (!draft || !current) return false;
    if (!dirty.count) { toast('没有改动'); return true; }
    const body: { set: Record<string, unknown>; title?: string; desc?: string } = { set: dirty.set };
    if (dirty.titleChanged) body.title = draft.title;
    if (dirty.descChanged) body.desc = draft.desc;
    await api(`/api/entries/${encodeURIComponent(draft.id)}`, { method: 'PATCH', body });
    toast(`已保存 ${dirty.count} 处改动`);
    await load(draft.id);
    await reload();
    return true;
  });

  // 引用格子 / 深链跳转前先过守卫：当前条目有未保存改动时，先落盘再离开。
  // 栏内字段 locator（目标就是本条目）不会触发 requestNavigate，因此不会打扰。
  const saveRef = useRef(save);
  saveRef.current = save;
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

  // 编辑后自动保存（与手动保存同一条链）。
  const autoSave = boot?.settings?.autoSaveFields === true;
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveRef = useRef(save);
  useEffect(() => { autoSaveRef.current = save; });
  useEffect(() => {
    if (!autoSave || !dirty.count) return undefined;
    if (autoTimer.current) clearTimeout(autoTimer.current);
    autoTimer.current = setTimeout(() => {
      autoTimer.current = null;
      void autoSaveRef.current();
    }, 800);
    return () => {
      if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
    };
  }, [autoSave, dirty.count, dirty.set, dirty.titleChanged, dirty.descChanged]);
  useEffect(() => () => { if (autoTimer.current) clearTimeout(autoTimer.current); }, []);

  const commitField = guard(async (key: string, value: unknown) => {
    if (!draft || !current) return false;
    const nextValues = { ...draft.values, [key]: value };
    const set: Record<string, unknown> = {};
    for (const f of current.entryFields || []) {
      if (norm(current.values[f.key]) !== norm(nextValues[f.key])) set[f.key] = nextValues[f.key];
    }
    const titleChanged = draft.title !== current.title;
    const descChanged = draft.desc !== (current.desc || '');
    const count = Object.keys(set).length + (titleChanged ? 1 : 0) + (descChanged ? 1 : 0);
    if (!count) { toast('没有改动'); return true; }
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
    const body: { set: Record<string, unknown>; title?: string; desc?: string } = { set };
    if (titleChanged) body.title = draft.title;
    if (descChanged) body.desc = draft.desc;
    await api(`/api/entries/${encodeURIComponent(draft.id)}`, { method: 'PATCH', body });
    toast(`已回写 ${count} 处改动`);
    await load(draft.id);
    await reload();
    return true;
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

  const fieldActions = {
    view: (_key: string, def: FieldDef) => setFieldView({ def }),
    history: (_key: string, def: FieldDef) => setFieldHistory({ def }),
    edit: (_key: string, def: FieldDef) => setFieldEdit({ def }),
    remove: (key: string, def: FieldDef) => { void removeField(key, def); },
  };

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

  /** 任务 #107：列表内拖动重排——把 from 插到 before 之前（同父级；跨父级仍走侧栏树）。 */
  const moveInList = guard(async (from: string, before: string) => {
    const target = list.find((e) => e.id === before);
    if (!target) return;
    await api(`/api/entries/${encodeURIComponent(from)}/move`, {
      method: 'POST',
      body: { parent: target.parent || 'root', before },
    });
    toast('已调整顺序');
    await load(draft?.id || entryRef.current || '');
    await reload();
  });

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

  return (
    <div className="template-wrap" onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="toolbar rowgap pad">
        <strong>条目</strong>
        <Tag>{list.length} 条</Tag>
        <span className="grow" />
        <button
          type="button"
          className={`btn small ghost icon-btn rail-toggle-btn${railCollapsed ? '' : ' active'}`}
          onClick={toggleRail}
          title={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
          aria-label={railCollapsed ? '显示右侧大纲' : '收起右侧大纲'}
          aria-pressed={!railCollapsed}
        >
          <MenuOutlined />
        </button>
        <button
          type="button"
          className={`btn small ghost icon-btn${mask ? ' active' : ''}`}
          onClick={() => patchUi({ mask: !mask })}
          title={mask ? '取消打码显示' : '打码显示（投屏/截图时用）'}
          aria-label={mask ? '取消打码显示' : '打码显示'}
        >
          {mask ? <EyeInvisibleOutlined /> : <EyeOutlined />}
        </button>
        {sidebarCollapsed ? <button className="btn small" onClick={addEntry}>新建条目</button> : null}
      </div>

      <div className="cols" ref={colsRef}>
        {listHidden ? null : (
          <EntryListColumn
            listW={listW}
            entries={list}
            count={list.length}
            shortcutDefs={listCountDefs}
            draftId={draft?.id}
            dragging={draggingCol}
            onPick={(e) => {
              if (e.id === draft?.id) return;
              requestNavigate(() => {
                patchUi({ entry: e.id });
                syncEntryHash(e.id);
                void loadEntry(e.id);
              });
            }}
            onCopyRef={copyEntryRef}
            onStartDrag={startColDrag}
            onResetDrag={resetColDrag}
            onAdd={addEntry}
            onMove={moveInList}
          />
        )}

        <EntryDetailColumn
          draft={draft}
          current={current}
          dirtyCount={dirty.count}
          skippedExcluded={skippedExcluded}
          structure={renderStructure}
          fieldDefs={fieldDefs}
          fieldActions={fieldActions}
          onSave={save}
          onCopyRef={copyEntryRef}
          onDraftTitle={(title) => setDraft((d) => (d ? { ...d, title } : d))}
          onCommitTitle={commitTitle}
          onDraftDesc={(desc) => setDraft((d) => (d ? { ...d, desc } : d))}
          onEditTags={() => setTagEdit({ tags: current?.tags || [] })}
          onAddField={() => setAf({ name: '', type: DEFAULT_FIELD_TYPE, group: groupOptions[0]?.id || '', value: '' })}
          onRestoreField={restoreField}
          onPatchField={patchField}
          onMoveBlock={moveBlock}
          onSetBlock={setBlock}
          onRemoveBlock={removeBlock}
          onAddPreset={addPreset}
          onCreateGroup={createGroup}
          onPickGroupFields={pickGroupFields}
          boardNotice={current && !(current.structure && current.structure.length)
            ? '服务端没有下发结构树：面板连的是旧进程（重启 nx-sk serve 后会恢复容器与编排）'
            : undefined}
          viewMode={current?.viewMode === 'doc' ? 'doc' : 'card'}
          onSetViewMode={setViewMode}
          onCloneEntry={cloneEntry}
          onAddBlockAfter={addBlockAfter}
          addBlockTypes={addTypes}
          onConvertBlock={convertBlock}
          convertBlockTypes={convertTypes}
          isDefaultEntry={!!(current?.id || draft?.id) && defaultEntryId === (current?.id || draft?.id)}
          onToggleDefault={toggleDefaultEntry}
          onCommitField={commitField}
          onDiscard={discardChanges}
          onRemoveEntry={removeEntry}
          onOpenHistory={() => setEntryHistoryOpen(true)}
        />

        {/* 大纲是「正文的索引」：用 renderStructure——doc 模式里容器已被拍平，
            这样点每一行都能真的滚到块（列一个点不动的分组行就是死控件）。 */}
        {railCollapsed ? null : (
          <EntryOutlineRail
            draft={draft}
            current={current}
            structure={renderStructure}
            fieldDefs={fieldDefs}
            viewMode={current?.viewMode === 'doc' ? 'doc' : 'card'}
            onJump={jumpToBlock}
            onSetViewMode={setViewMode}
            onEditTags={() => setTagEdit({ tags: current?.tags || [] })}
            onOpenHistory={() => setEntryHistoryOpen(true)}
            onCopyRef={() => { void copyEntryRef(current || draft); }}
            onClose={toggleRail}
            menuItems={entryMenuItems({
              onCopyRef: () => { void copyEntryRef(current || draft); },
              onToggleDefault: () => { void toggleDefaultEntry(); },
              onOpenHistory: () => setEntryHistoryOpen(true),
              onSetViewMode: () => { void setViewMode(); },
              onCloneEntry: cloneEntry,
              onRemoveEntry: () => { void removeEntry(); },
            }, {
              viewMode: current?.viewMode === 'doc' ? 'doc' : 'card',
              isDefaultEntry: !!(current?.id || draft?.id) && defaultEntryId === (current?.id || draft?.id),
            })}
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
