// 视图模式：卡片 / 文档 / 画布（任务 #87 新增第三态「画布」）。
//
// 从 index.tsx 里拆出来有两个原因：
//   1. 那个文件已经贴着行数预算的上限，视图切换的逻辑单独成模块更好读；
//   2. 三态之间的语义（doc↔card 是二态互切，canvas 是并列的第三态）集中在一处，
//      免得散在页面里改着改着把既有二态语义改了。
import { useCallback, useState } from 'react';
import { api } from '../../api/client.ts';

export type EntryViewMode = 'card' | 'doc' | 'canvas';

/** 归一：服务端只认三个值，别的（老数据、脏数据）一律当卡片。 */
export function normalizeViewMode(raw: unknown): EntryViewMode {
  return raw === 'doc' ? 'doc' : raw === 'canvas' ? 'canvas' : 'card';
}

export interface UseEntryViewModeOptions {
  /** 当前条目（判视图模式用）。 */
  viewMode: EntryViewMode;
  /** 条目 id（写回用）。 */
  entryId: string;
  /** 保存后的重读（画布布局、视图模式都要落到服务端再重读）。 */
  load: (id: string) => Promise<unknown>;
  /** 全量刷新（视图切换要同步侧栏的呈现状态）。 */
  reload: () => Promise<unknown>;
  /** 未保存改动时的守门（脏草稿不让切）。 */
  guard: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => Promise<Awaited<R> | undefined>;
}

export interface UseEntryViewMode {
  /** 切到指定模式。 */
  setViewMode: (next: EntryViewMode) => Promise<void>;
  /** 卡片 ↔ 文档：既有二态语义，保持不变。 */
  toggleDocMode: () => Promise<void>;
  /** 画布 ↔ 块视图：画布是并列的第三态。 */
  toggleCanvasMode: () => Promise<void>;
}

/**
 * 视图模式切换的统一入口。
 *
 * 切换是**写服务端再重读**：视图模式落在条目数据上，切完别的入口
 * （侧栏、另一条条目）也要跟着对，所以不搞前端本地态。
 */
export function useEntryViewMode(options: UseEntryViewModeOptions): UseEntryViewMode {
  const { viewMode, entryId, load, reload, guard } = options;

  const setViewMode = useCallback(async (next: EntryViewMode) => {
    if (!entryId) return;
    await api(`/api/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: { 'view-mode': next } });
    await load(entryId);
    await reload();
  }, [entryId, load, reload]);

  const toggleDocMode = useCallback(async () => {
    await setViewMode(viewMode === 'doc' ? 'card' : 'doc');
  }, [setViewMode, viewMode]);

  const toggleCanvasMode = useCallback(async () => {
    await setViewMode(viewMode === 'canvas' ? 'card' : 'canvas');
  }, [setViewMode, viewMode]);

  return { setViewMode: guard(setViewMode), toggleDocMode: guard(toggleDocMode), toggleCanvasMode: guard(toggleCanvasMode) };
}

/** 画布视图里选中的块 key（与块视图共享，双向定位）。 */
export function useCanvasSelection() {
  const [canvasSelected, setCanvasSelected] = useState('');
  return { canvasSelected, setCanvasSelected };
}
