// 条目的**保存链**：脏值 → 保存体 → 手动保存 / 自动保存 / 字段回写。
//
// 为什么单独一个模块（任务 #110）：这三条路径共享同一份「脏值 → body」算法，
// 也共享同一道闸门（刚存过的那一份不再存第二遍）。放在页面里会越滚越大，
// 而且闸门一散就容易漏掉其中一条路径——漏一条就又是 endless 的 PATCH 链。
//
// 三条路径：
//   · save()        —— 手动保存（Ctrl+S / 导航守卫 / 手动模式的「保存」按钮）。
//   · 自动保存      —— 改完停手 800ms 自动存（文档模式默认开启；设置项 autoSaveFields 管卡片/画布）。
//                      成功**不弹提示**（Notion 不提醒你已经保存了）；只有在网络断开 / 保存失败时
//                      才进入 saveError 状态，由页面显示「未保存 · 失去连接 / 保存失败」+ 重试。
//   · commitField() —— 面板自己写回某个字段（quick / grill 的工作台落盘）。
//
// 闸门（任务 #110）：服务端归一（各字段类型的 coerce）会重排对象的键，
// 面板手里那份与服务端存的那份键序不同。以前逐字比较 → 脏值永远清不掉 →
// 自动保存每 800ms 存一次、每存一次弹一条「已保存 N 处改动」，右下角堆成一片。
// 现在两处兜底：脏值比较走**稳定序列化**（键序无关），自动保存再叠一道
// 「跟刚存过的那份一样就不存」的闸门。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.ts';
import { stableStringify } from '../../../../shared/json.ts';
import { norm } from './viewTypes.ts';
import type { Draft, EntryDetail } from './viewTypes.ts';

/** 脏值：哪些字段变了、标题/描述变了没有。 */
export interface EntryDirty {
  set: Record<string, unknown>;
  titleChanged: boolean;
  descChanged: boolean;
  count: number;
}

/** PATCH 的请求体：只带真的变了的那几处。 */
export interface EntrySaveBody {
  set: Record<string, unknown>;
  title?: string;
  desc?: string;
}

/** 自动保存失败态：只有它出现时页面才显示常驻的「未保存」提示（任务 #217）。 */
export interface EntrySaveError {
  /** true = 断网 / 服务连不上（文案是「失去连接」）；false = 服务端拒绝（保存失败）。 */
  offline: boolean;
  message: string;
}

const EMPTY_DIRTY: EntryDirty = { set: {}, titleChanged: false, descChanged: false, count: 0 };
const AUTO_SAVE_MS = 800;

/** 面板用的 toast / guard（来自 store）。 */
interface ToastApi {
  toast: (message: string, kind?: string, undo?: { label?: string; run: () => void | Promise<void> }, key?: string) => void;
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
}

export interface EntrySaveApi {
  /** 脏值（页面用它挂「离开前提醒」）。 */
  dirty: EntryDirty;
  /** 手动保存：true = 已落盘 / 本来就没改动（有「已保存」提示）。 */
  save: () => Promise<boolean | undefined>;
  /** 自动保存同一路径但静默（不弹提示）：导航前自动落盘、断线重试都用它。 */
  saveSilent: () => Promise<boolean>;
  /** 面板写回某个字段（quick / grill 工作台落盘）。 */
  commitField: (key: string, value: unknown) => Promise<boolean | undefined>;
  /** 放弃改动时：把待发的自动保存掐掉（别把刚放弃的内容又存回去）并清掉失败态。 */
  cancelAutoSave: () => void;
  /** 自动保存失败态；null = 正常（不显示任何「未保存」提示）。 */
  saveError: EntrySaveError | null;
}

function computeDirty(draft: Draft | null, current: EntryDetail | null): EntryDirty {
  if (!draft || !current) return EMPTY_DIRTY;
  const set: Record<string, unknown> = {};
  const defs = current.entryFields?.length ? current.entryFields : [];
  for (const f of defs) {
    if (norm(current.values[f.key]) !== norm(draft.values[f.key])) set[f.key] = draft.values[f.key];
  }
  const titleChanged = draft.title !== current.title;
  const descChanged = draft.desc !== (current.desc || '');
  return {
    set, titleChanged, descChanged,
    count: Object.keys(set).length + (titleChanged ? 1 : 0) + (descChanged ? 1 : 0),
  };
}

function buildBody(draft: Draft, dirty: EntryDirty): EntrySaveBody {
  const body: EntrySaveBody = { set: dirty.set };
  if (dirty.titleChanged) body.title = draft.title;
  if (dirty.descChanged) body.desc = draft.desc;
  return body;
}

/** 失败归因：断网 / fetch 抛 TypeError / 超时算「失去连接」，其它算服务端「保存失败」。 */
function failureOf(e: unknown): EntrySaveError {
  const err = e as Error & { name?: string };
  const msg = String(err?.message || err || '未知错误');
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false)
    || err?.name === 'TypeError'
    || /Failed to fetch|NetworkError|Load failed|fetch failed|请求超时/i.test(msg);
  return offline
    ? { offline: true, message: '未保存 · 失去连接' }
    : { offline: false, message: `未保存 · 保存失败：${msg}` };
}

export function useEntrySave(opts: {
  draft: Draft | null;
  current: EntryDetail | null;
  /** 自动保存开关（文档模式恒为开；卡片/画布读设置项 autoSaveFields）。 */
  autoSave: boolean;
  /** 存完重读这一条并刷新全局（草稿保留；确认条目与服务端一致，脏值归零）。 */
  refresh: (id: string) => Promise<unknown>;
  /** 结构类乐观操作（加块）落定前不保存：等它们进了服务端再算脏值。 */
  awaitPending?: () => Promise<unknown>;
} & ToastApi): EntrySaveApi {
  const { draft, current, autoSave, refresh, awaitPending, toast } = opts;

  // 保存一律读 ref（最新草稿 / 确认条目），不受 effect 闭包那一拍影响。
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const currentRef = useRef(current);
  currentRef.current = current;
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const pendingRef = useRef(awaitPending);
  pendingRef.current = awaitPending;

  const [saveError, setSaveError] = useState<EntrySaveError | null>(null);

  const dirty = useMemo<EntryDirty>(() => computeDirty(draft, current), [draft, current]);
  /** 保存体：脏值 → PATCH 的 body（手动保存 / 自动保存 / 回写共用同一份算法）。 */
  const saveBody = useMemo<EntrySaveBody | null>(
    () => (draft && current ? buildBody(draft, dirty) : null),
    [draft, current, dirty],
  );

  // 任务 #110：刚存过的那一份不再存第二遍（自动保存的闸门）。
  const lastSavedSig = useRef('');
  /** 正在存的那一次（并发调用合并成同一发，不叠请求）。 */
  const savingRef = useRef<Promise<boolean> | null>(null);

  const runSave = useCallback(async (silent: boolean): Promise<boolean> => {
    if (!draftRef.current || !currentRef.current) return false;
    // 乐观加块还在路上：等它们落库再把脏值（可能包含新块的输入）一次存掉。
    try { await pendingRef.current?.(); } catch { /* 队列内部已兜住 */ }
    if (savingRef.current) {
      try { await savingRef.current; } catch { /* 上一发失败由上面那次报 */ }
    }
    const d = draftRef.current;
    const c = currentRef.current;
    if (!d || !c) return false;
    const dirtyNow = computeDirty(d, c);
    if (!dirtyNow.count) {
      setSaveError(null);
      if (!silent) toast('没有改动', 'ok', undefined, 'entry-save');
      return true;
    }
    const body = buildBody(d, dirtyNow);
    const run = (async () => {
      try {
        await api(`/api/entries/${encodeURIComponent(d.id)}`, { method: 'PATCH', body });
        lastSavedSig.current = stableStringify(body);
        setSaveError(null);
        if (!silent) toast(`已保存 ${dirtyNow.count} 处改动`, 'ok', undefined, 'entry-save');
        await refreshRef.current(d.id);
        return true;
      } catch (e) {
        setSaveError(failureOf(e));
        if (!silent) toast((e as Error)?.message || String(e), 'bad');
        return false;
      }
    })();
    savingRef.current = run;
    try {
      return await run;
    } finally {
      savingRef.current = null;
    }
  }, [toast]);
  const runRef = useRef(runSave);
  runRef.current = runSave;

  const save = useCallback(() => runSave(false), [runSave]);
  const saveSilent = useCallback(() => runSave(true), [runSave]);

  // 编辑后自动保存（与手动保存同一条链）：成功静默；失败进 saveError，页面才显示提示条。
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = useCallback(() => {
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
  }, []);
  useEffect(() => {
    if (!autoSave) return undefined;
    if (!dirty.count) {
      clearTimer();
      setSaveError((prev) => (prev ? null : prev));
      return undefined;
    }
    // 断网时不起定时器、直接标「失去连接」；恢复联网（online 监听）后自动续存。
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSaveError((prev) => (prev?.offline ? prev : { offline: true, message: '未保存 · 失去连接' }));
      return undefined;
    }
    // 任务 #110：跟刚存过的那份一模一样 → 不再存第二遍。
    if (saveBody && stableStringify(saveBody) === lastSavedSig.current) return undefined;
    clearTimer();
    autoTimer.current = setTimeout(() => {
      autoTimer.current = null;
      void runRef.current(true);
    }, AUTO_SAVE_MS);
    return clearTimer;
  }, [autoSave, dirty.count, saveBody, clearTimer]);
  useEffect(() => clearTimer, [clearTimer]);

  // 断网 / 恢复联网：断网且有未保存改动 → 立刻标失去连接；联网后静默重试。
  useEffect(() => {
    if (!autoSave) return undefined;
    const onOffline = () => {
      if (computeDirty(draftRef.current, currentRef.current).count) {
        setSaveError({ offline: true, message: '未保存 · 失去连接' });
      }
    };
    const onOnline = () => { void runRef.current(true); };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [autoSave]);

  const commitField = opts.guard(async (key: string, value: unknown) => {
    const d = draftRef.current;
    const c = currentRef.current;
    if (!d || !c) return false;
    const nextValues = { ...d.values, [key]: value };
    const set: Record<string, unknown> = {};
    for (const f of c.entryFields || []) {
      if (norm(c.values[f.key]) !== norm(nextValues[f.key])) set[f.key] = nextValues[f.key];
    }
    const titleChanged = d.title !== c.title;
    const descChanged = d.desc !== (c.desc || '');
    const count = Object.keys(set).length + (titleChanged ? 1 : 0) + (descChanged ? 1 : 0);
    if (!count) { toast('没有改动', 'ok', undefined, 'entry-save'); return true; }
    clearTimer();
    const body: EntrySaveBody = { set };
    if (titleChanged) body.title = d.title;
    if (descChanged) body.desc = d.desc;
    try {
      await api(`/api/entries/${encodeURIComponent(d.id)}`, { method: 'PATCH', body });
    } catch (e) {
      setSaveError(failureOf(e));
      throw e;
    }
    // 这一份已经落盘了：记下来，自动保存别再存同一遍（任务 #110）。
    lastSavedSig.current = stableStringify(body);
    setSaveError(null);
    toast(`已回写 ${count} 处改动`, 'ok', undefined, 'entry-writeback');
    await refreshRef.current(d.id);
    return true;
  });

  const cancelAutoSave = useCallback(() => {
    clearTimer();
    setSaveError(null);
  }, [clearTimer]);

  return { dirty, save, saveSilent, commitField, cancelAutoSave, saveError };
}
