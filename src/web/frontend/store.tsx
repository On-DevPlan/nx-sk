import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { api } from './api/client.ts';
import type { Boot, UiState } from '../../shared/model.ts';

export const LS_KEY = 'nx-sk-ui';

/**
 * 任务 #30：顶栏「刷新数据」一个入口同时刷新**全局**（bootstrap：侧栏计数 / 设置）
 * 与**当前页自己的数据**（条目模板的 dump）。store 只管 bootstrap，页面级数据各自订阅
 * 这个事件重拉——避免每个模块都往顶栏塞一份「刷新」按钮。
 */
export const REFRESH_EVENT = 'nx-sk:refresh';

/**
 * 任务 #146：全局 Ctrl/⌘+S 的「内置保存」广播。
 * App 统一拦掉浏览器默认的「保存网页」，再广播这个事件；当前页（条目 / 设置）
 * 各自把已有的保存链挂上来——不在页面里各写一份 keydown，也不会重复弹浏览器对话框。
 */
export const SAVE_EVENT = 'nx-sk:save';

/**
 * 当前页把「内置保存」挂到全局 Ctrl/⌘+S 上（任务 #146）：事件由 App 在拦掉浏览器
 * 保存网页后广播；handler 用 ref 兜住最新闭包，调用方不用手写监听与清理。
 */
export function useSaveShortcut(handler: () => unknown): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const onSave = () => { void ref.current(); };
    window.addEventListener(SAVE_EVENT, onSave);
    return () => window.removeEventListener(SAVE_EVENT, onSave);
  }, []);
}

// 只持久化**选择**，不持久化**数据**——数据永远从 /api 拉，避免陈旧缓存。
export const DEFAULT_UI: UiState = {
  // 当前 tab。空串 = **还没做过选择**，此时由 App 回落到 settings.defaultTemplate
  // （再不行才是第一个条目模板）。写死成 'job' 会让「默认条目模板」这个设置项彻底失效，
  // 而且删掉 job 条目模板后首屏就落在一个不存在的 id 上。
  view: '',
  entry: '', // 各条目模板选中的条目
  q: '', // 搜索词
  mask: false, // 打码显示密文字段（默认原文；投屏时勾上）
};

function loadUi(): UiState {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    // 旧版本把「当前 tab」也落了盘。现在它归地址栏管（见 App 的 hash 处理），
    // 落盘会和 settings.defaultTemplate 抢「打开时落在哪」——用户改了默认条目模板
    // 却看不到变化，正是双记忆源最典型的表现。老数据就地丢弃。
    if (saved && typeof saved === 'object') delete saved.view;
    return { ...DEFAULT_UI, ...saved };
  } catch {
    return { ...DEFAULT_UI };
  }
}

/** 页内弹窗的参数（调用方按需传，未列出的键原样透传）。 */
export interface DialogOptions {
  title?: ReactNode;
  message?: ReactNode;
  detail?: string;
  body?: ReactNode;
  danger?: boolean;
  input?: { defaultValue?: string; placeholder?: string };
  confirmText?: string;
  cancelText?: string;
  hideCancel?: boolean;
  okText?: string;
  [k: string]: unknown;
}

interface ToastItem {
  id: string;
  message: string;
  kind: string;
  /** 任务 #107：可撤销操作的「撤回」按钮（有它 = 这条 toast 显示撤回入口，停留更久）。 */
  undo?: ToastUndo;
  /**
   * 任务 #110：同一条「事」的身份。
   * 给了 key 的 toast 同一时刻**只留一条**：再来一次就地换文案，不新起一条
   * （右下角不许堆成一片挡住操作）。
   */
  key?: string;
}

/** 可撤销 toast 的撤回入口。 */
export interface ToastUndo {
  label?: string;
  run: () => void | Promise<void>;
}

interface DialogState extends DialogOptions {
  resolve?: (value: unknown) => void;
}

/** 右下角同时最多留几条 toast（超出的挤掉最老的一条）。 */
const MAX_TOASTS = 3;

export interface StoreValue {
  boot: Boot | null;
  bootError: string | null;
  ui: UiState;
  /** 只读镜像：供事件监听在同一次回调里读取最新 ui，避免依赖 ui 反复重挂监听。 */
  uiRef: RefObject<UiState>;
  patchUi: (patch: Partial<UiState>) => void;
  reload: () => Promise<Boot | null>;
  toast: (message: string, kind?: string, undo?: ToastItem['undo'], key?: string) => void;
  dialog: (opts: DialogOptions) => Promise<unknown>;
  closeDialog: (value?: unknown) => void;
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
  toasts: ToastItem[];
  dialogState: DialogState | null;
}

const Ctx = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children?: ReactNode }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [ui, setUi] = useState<UiState>(loadUi);
  /** hashchange 监听等同步读取最新 ui（比如同一视图内换条目深链），不靠重建监听。 */
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialogState, setDialogState] = useState<DialogState | null>(null);
  /** 任务 #110：当前 toast 列表的镜像（合并同一条时要在 setState 之外先看一眼）。 */
  const toastsRef = useRef<ToastItem[]>([]);
  toastsRef.current = toasts;
  /** 每条 toast 的消失计时（就地合并时要先把旧的清掉再重新计）。 */
  const toastTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const clearToastTimer = useCallback((id: string) => {
    const timer = toastTimers.current[id];
    if (!timer) return;
    clearTimeout(timer);
    delete toastTimers.current[id];
  }, []);

  const patchUi = useCallback((patch: Partial<UiState>) => {
    setUi((prev) => {
      const next = { ...prev, ...patch };
      try {
        // 只持久化**跨会话有意义**的选择；当前 tab 不在其中（它由地址栏决定，
        // 见 App 里的解析顺序）。其余键一律照存，将来加键不必记得改这里。
        const rest: Record<string, unknown> = { ...next };
        delete rest.view;
        localStorage.setItem(LS_KEY, JSON.stringify(rest));
      } catch { /* 隐私模式 */ }
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    try {
      const data = await api<Boot>('/api/bootstrap');
      setBoot(data);
      setBootError(null);
      return data;
    } catch (e) {
      setBootError((e as Error).message || String(e));
      return null;
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const toast = useCallback((message: string, kind = 'ok', undo?: ToastItem['undo'], key?: string) => {
    // 任务 #110：同一件事（同一个 key，或同一条文案）**只留一条**——
    // 再来一次就地换文案并重新计时，不新起一条。
    // 不设这道合并时，一次自动保存能连着弹十几条，右下角堆起来挡住操作。
    const hit = key
      ? toastsRef.current.find((x) => x.key === key)
      : toastsRef.current.find((x) => x.kind === kind && x.message === message);
    const life = undo ? 8000 : 2600;
    if (hit) {
      clearToastTimer(hit.id);
      setToasts((t) => t.map((x) => (x.id === hit.id
        ? { ...x, message, kind, ...(undo ? { undo } : {}) }
        : x)));
      toastTimers.current[hit.id] = setTimeout(() => {
        delete toastTimers.current[hit.id];
        setToasts((t) => t.filter((x) => x.id !== hit.id));
      }, life);
      return;
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((t) => {
      const next = [...t, { id, message, kind, ...(undo ? { undo } : {}), ...(key ? { key } : {}) }];
      if (next.length <= MAX_TOASTS) return next;
      // 超了：挤掉最老的一条（带「撤回」的那条最后才动——它要给用户点的时间更长）。
      const plain = next.findIndex((x) => !x.undo);
      const drop = plain >= 0 ? plain : 0;
      return next.filter((_, i) => i !== drop);
    });
    // 带撤回的 toast 停留更久（用户要来得及点）；普通反馈 2.6s。
    toastTimers.current[id] = setTimeout(() => {
      delete toastTimers.current[id];
      setToasts((t) => t.filter((x) => x.id !== id));
    }, life);
  }, [clearToastTimer]);

  // Promise 风格：调用处读起来是同步的 —— `const ok = await dialog({...}); if (!ok) return;`
  const dialog = useCallback((opts: DialogOptions) => new Promise<unknown>((resolve) => {
    setDialogState({ ...opts, resolve });
  }), []);

  const closeDialog = useCallback((value?: unknown) => {
    setDialogState((cur) => { cur?.resolve?.(value); return null; });
  }, []);

  // 包装函数必须**透传参数**：大量 guard(async (row) => …) 形式的行级操作
  // 靠调用方传入对象——不透传的话 row 恒为 undefined，
  // 抛 "Cannot read properties of undefined (reading 'name')"（真实事故：密钥页 CRUD 全挂）。
  // 返回值也要透传（失败时给 undefined）：调用处据此决定「要不要清空刚填的表单」，
  // 否则失败的输入被清掉，用户只能重打一遍。
  const guard = useCallback(<A extends unknown[], R>(fn: (...args: A) => R) => async (...args: A): Promise<Awaited<R> | undefined> => {
    try {
      return await fn(...args);
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
      return undefined;
    }
  }, [toast]);

  const value = useMemo<StoreValue>(() => ({
    boot, bootError, ui, uiRef, patchUi, reload, toast, dialog, closeDialog, guard, toasts, dialogState,
  }), [boot, bootError, ui, patchUi, reload, toast, dialog, closeDialog, guard, toasts, dialogState]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore 必须在 StoreProvider 内使用');
  return v;
}

