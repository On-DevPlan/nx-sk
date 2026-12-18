// 条目的**保存链**：脏值 → 保存体 → 手动保存 / 自动保存 / 字段回写。
//
// 为什么单独一个模块（任务 #110）：这三条路径共享同一份「脏值 → body」算法，
// 也共享同一道闸门（刚存过的那一份不再存第二遍）。放在页面里会越滚越大，
// 而且闸门一散就容易漏掉其中一条路径——漏一条就又是 endless 的 PATCH 链。
//
// 三条路径：
//   · save()        —— 手动保存（工具条「保存」/ 导航守卫「保存并打开」）。
//   · 自动保存      —— 改完停手 800ms 自动存（设置项 autoSaveFields，默认关）。
//   · commitField() —— 面板自己写回某个字段（quick / grill 的工作台落盘）。
//
// 闸门（任务 #110）：服务端归一（各字段类型的 coerce）会重排对象的键，
// 面板手里那份与服务端存的那份键序不同。以前逐字比较 → 脏值永远清不掉 →
// 自动保存每 800ms 存一次、每存一次弹一条「已保存 N 处改动」，右下角堆成一片。
// 现在两处兜底：脏值比较走**稳定序列化**（键序无关），自动保存再叠一道
// 「跟刚存过的那份一样就不存」的闸门。
import { useEffect, useMemo, useRef } from 'react';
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

const EMPTY_DIRTY: EntryDirty = { set: {}, titleChanged: false, descChanged: false, count: 0 };

/** 面板用的 toast / guard（来自 store）。 */
interface ToastApi {
  toast: (message: string, kind?: string, undo?: { label?: string; run: () => void | Promise<void> }, key?: string) => void;
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
}

export interface EntrySaveApi {
  /** 脏值（页面用它挂「离开前提醒」）。 */
  dirty: EntryDirty;
  /** 手动保存：true = 已落盘 / 本来就没改动。 */
  save: () => Promise<boolean | undefined>;
  /** 面板写回某个字段（quick / grill 工作台落盘）。 */
  commitField: (key: string, value: unknown) => Promise<boolean | undefined>;
  /** 放弃改动时：把待发的自动保存掐掉（别把刚放弃的内容又存回去）。 */
  cancelAutoSave: () => void;
}

export function useEntrySave(opts: {
  draft: Draft | null;
  current: EntryDetail | null;
  /** 设置项：改完停手 800ms 自动存。 */
  autoSave: boolean;
  /** 存完重读这一条（keepId 传进去 = 保住草稿里正在改的内容）。 */
  load: (keepId?: string) => Promise<unknown>;
  /** 存完重读全局（bootstrap）。 */
  reload: () => Promise<unknown>;
} & ToastApi): EntrySaveApi {
  const { draft, current, autoSave, load, reload, toast, guard } = opts;

  const dirty = useMemo<EntryDirty>(() => {
    if (!draft || !current) return EMPTY_DIRTY;
    const set: Record<string, unknown> = {};
    const defs = current.entryFields?.length ? current.entryFields : [];
    for (const f of defs) {
      if (norm(current.values[f.key]) !== norm(draft.values[f.key])) set[f.key] = draft.values[f.key];
    }
    const titleChanged = draft.title !== current.title;
    const descChanged = draft.desc !== (current.desc || '');
    return { set, titleChanged, descChanged, count: Object.keys(set).length + (titleChanged ? 1 : 0) + (descChanged ? 1 : 0) };
  }, [draft, current]);

  /** 保存体：脏值 → PATCH 的 body（手动保存 / 自动保存 / 回写共用同一份算法）。 */
  const saveBody = useMemo<EntrySaveBody | null>(() => {
    if (!draft || !current) return null;
    const body: EntrySaveBody = { set: dirty.set };
    if (dirty.titleChanged) body.title = draft.title;
    if (dirty.descChanged) body.desc = draft.desc;
    return body;
  }, [draft, current, dirty]);

  // 任务 #110：刚存过的那一份不再存第二遍（自动保存的闸门）。
  const lastSavedSig = useRef('');
  /** 正在存的那一次（并发调用合并成同一发，不叠请求）。 */
  const savingRef = useRef<Promise<boolean> | null>(null);

  const save = guard(async (): Promise<boolean> => {
    if (!draft || !current) return false;
    if (!dirty.count) { toast('没有改动', 'ok', undefined, 'entry-save'); return true; }
    if (savingRef.current) return savingRef.current;
    const body = saveBody;
    if (!body) return false;
    const run = (async () => {
      await api(`/api/entries/${encodeURIComponent(draft.id)}`, { method: 'PATCH', body });
      lastSavedSig.current = stableStringify(body);
      toast(`已保存 ${dirty.count} 处改动`, 'ok', undefined, 'entry-save');
      await load(draft.id);
      await reload();
      return true;
    })();
    savingRef.current = run;
    try {
      return await run;
    } finally {
      savingRef.current = null;
    }
  });

  // 编辑后自动保存（与手动保存同一条链）。
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveRef = useRef(save);
  useEffect(() => { autoSaveRef.current = save; });
  useEffect(() => {
    if (!autoSave || !dirty.count) return undefined;
    // 任务 #110：跟刚存过的那份一模一样 → 不再存第二遍。
    // 不设这道闸门时，一次改动会变成 endless 的 PATCH 链（每 800ms 存一次、
    // 每存一次弹一条提示，右下角堆成一片）。
    if (saveBody && stableStringify(saveBody) === lastSavedSig.current) return undefined;
    if (autoTimer.current) clearTimeout(autoTimer.current);
    autoTimer.current = setTimeout(() => {
      autoTimer.current = null;
      void autoSaveRef.current();
    }, 800);
    return () => {
      if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
    };
  }, [autoSave, dirty.count, saveBody]);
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
    if (!count) { toast('没有改动', 'ok', undefined, 'entry-save'); return true; }
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
    const body: EntrySaveBody = { set };
    if (titleChanged) body.title = draft.title;
    if (descChanged) body.desc = draft.desc;
    await api(`/api/entries/${encodeURIComponent(draft.id)}`, { method: 'PATCH', body });
    // 这一份已经落盘了：记下来，自动保存别再存同一遍（任务 #110）。
    lastSavedSig.current = stableStringify(body);
    toast(`已回写 ${count} 处改动`, 'ok', undefined, 'entry-writeback');
    await load(draft.id);
    await reload();
    return true;
  });

  return { dirty, save, commitField, cancelAutoSave: () => { if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; } } };
}
