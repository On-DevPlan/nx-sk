// 视图模式：卡片 / 文档 / 画布（任务 #87 新增第三态「画布」，任务 #88 收成三段选择器）。
//
// 从 index.tsx 里拆出来有两个原因：
//   1. 那个文件已经贴着行数预算的上限，视图切换的逻辑单独成模块更好读；
//   2. 三态之间的语义集中在一处，免得散在页面里改着改着把语义改了。
//
// 任务 #88 的关键改动：**画面先变、落盘后到**。
// 改前 setViewMode 是「PATCH → 重读 → 重载 → 才重渲染」，UI 变更被压在一次服务端往返之后，
// 实测点击到出画 40-60ms（见 .tool/88/ 的改前测量），主人反馈「点了不即时」。
// 现在：点一下先落本地乐观态（同一次事件循环内换画面），持久化在后台异步做；
// 落盘失败就退回服务端真值，并走既有 toast 通道——不把 UI 卡在错的态。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.ts';

export type EntryViewMode = 'card' | 'doc' | 'canvas';

/** 归一：服务端只认三个值，别的（老数据、脏数据）一律当卡片。 */
export function normalizeViewMode(raw: unknown): EntryViewMode {
  return raw === 'doc' ? 'doc' : raw === 'canvas' ? 'canvas' : 'card';
}

/**
 * 三段选择器的段序与文案（右栏胶囊、画布工具条、「更多」菜单共用一份）。
 * 语义统一成「选中哪一段就切到哪一段」——不再有「切回块视图」这种反向 toggle。
 */
export const VIEW_MODE_SEGMENTS: { mode: EntryViewMode; label: string; hint: string }[] = [
  { mode: 'card', label: '卡片', hint: '块视图：每块一格，可拖排' },
  { mode: 'doc', label: '文档', hint: '文档视图：拍平成连续正文' },
  { mode: 'canvas', label: '画布', hint: '画布视图：节点 + 块间链接' },
];

export interface UseEntryViewModeOptions {
  /** 服务端真值（条目数据里的 view_mode）。 */
  viewMode: EntryViewMode;
  /** 条目 id（写回用）。 */
  entryId: string;
  /** 未保存改动时的守门（脏草稿不让切）。 */
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
}

export interface UseEntryViewMode {
  /** **画面上**的呈现：乐观值优先，没在切时就是服务端真值。 */
  viewMode: EntryViewMode;
  /** 切到指定模式：画面立即变，落盘在后台。 */
  setViewMode: (next: EntryViewMode) => Promise<void>;
}

/**
 * 视图模式切换的统一入口。
 *
 * 视图模式落在条目数据上（切到别的条目也得跟着对），所以最终还是要写服务端；
 * 但**画面不必等它**：先切画面、再后台落盘，是这一版的核心。
 *
 * 落盘成功后**不再整条重读**（改前是 PATCH → 重读 → 重载）：重读会把正文整块重画一遍，
 * 把「点了马上变」又拖回去（实测首切多等 200ms+）。视图模式只决定「画哪一棵树」，
 * 页面里已经用乐观态驱动了；等下一次自然重读时服务端会带新的 view_mode 回来。
 */
export function useEntryViewMode(options: UseEntryViewModeOptions): UseEntryViewMode {
  const { viewMode: serverMode, entryId, guard } = options;
  // 乐观态：只记「这一条现在是什么模式」——换了条目自动作废（entryId 对不上就不采信）。
  const [pending, setPending] = useState<{ entryId: string; mode: EntryViewMode } | null>(null);
  // 连着快点两段：把 PATCH 串成一条链，服务端落盘的顺序 = 点击的顺序（不并发抢跑）。
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const viewMode = useMemo<EntryViewMode>(
    () => (pending && pending.entryId === entryId ? pending.mode : serverMode),
    [pending, entryId, serverMode],
  );

  // 服务端已经认了新模式（某次自然重读带回来的）→ 乐观态退场（画面不闪）。
  useEffect(() => {
    if (pending && pending.entryId === entryId && pending.mode === serverMode) setPending(null);
  }, [pending, entryId, serverMode]);

  const setViewMode = useCallback(async (next: EntryViewMode) => {
    if (!entryId) return;
    const current = pending && pending.entryId === entryId ? pending.mode : serverMode;
    if (next === current) return;
    // —— 画面先变：setState 排进同一个事件循环，浏览器还没画就已经是新视图 ——
    setPending({ entryId, mode: next });
    const req = chainRef.current.then(async () => {
      await api(`/api/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: { 'view-mode': next } });
    });
    // 链本身不 reject（否则一次失败会带崩后面几次），错误由下面这次调用自己接。
    chainRef.current = req.catch(() => {});
    try {
      await req;
    } catch (e) {
      // 落盘失败：退回服务端真值（不把 UI 卡在错的态）；错误交给 guard 弹 toast。
      setPending((p) => (p && p.entryId === entryId && p.mode === next ? null : p));
      throw e;
    }
  }, [entryId, serverMode, pending]);

  return { viewMode, setViewMode: guard(setViewMode) };
}

/** 画布视图里选中的块 key（与块视图共享，双向定位）。 */
export function useCanvasSelection() {
  const [canvasSelected, setCanvasSelected] = useState('');
  return { canvasSelected, setCanvasSelected };
}
