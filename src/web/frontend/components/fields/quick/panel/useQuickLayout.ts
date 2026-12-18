// quick 工作台的**版面**：两栏的分界、历史区的高度，都能**拖着改**（拽线）。
//
// 口径（任务 #111）：「不同的面板要支持拽线」——分栏不是写死的 50/50，
// 历史区也不是固定高度；用户拖着把手改，改完按字段 key 记在 localStorage，
// 下次打开还在（不写进条目值：版面是「怎么看」，不是「存了什么」）。
//
// 手感参照正文板的列宽拖拽（pages/entries）：按下把手 → 窗口级监听 pointermove
// → 松手落定；拖动时给「正在拖」的反馈（把手高亮 + 竖线）。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

export interface QuickLayout {
  /** 左栏（输入）占工作区宽度的百分比。 */
  split: number;
  /** 历史区高度（px）。 */
  historyH: number;
  /** 历史区收起。 */
  collapsed: boolean;
}

const DEFAULTS: QuickLayout = { split: 50, historyH: 240, collapsed: false };
const MIN_SPLIT = 25;
const MAX_SPLIT = 75;
const MIN_HISTORY_H = 120;

const storageKey = (fieldKey: string) => `nx-sk-quick-layout:${fieldKey}`;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function read(fieldKey: string): QuickLayout {
  try {
    const raw = localStorage.getItem(storageKey(fieldKey));
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<QuickLayout>;
    return {
      split: typeof v.split === 'number' ? clamp(v.split, MIN_SPLIT, MAX_SPLIT) : DEFAULTS.split,
      historyH: typeof v.historyH === 'number' ? Math.max(MIN_HISTORY_H, v.historyH) : DEFAULTS.historyH,
      collapsed: !!v.collapsed,
    };
  } catch {
    return DEFAULTS;
  }
}

/**
 * 版面状态 + 两个拖拽把手。
 *
 * `workRef` 是两栏那块的元素（算列宽百分比要用它的宽度）；
 * 历史区的高度以上下边界算：把手在历史区**上沿**，往上拖 = 变高。
 */
export function useQuickLayout(fieldKey: string, workRef: RefObject<HTMLElement | null>) {
  const [layout, setLayout] = useState<QuickLayout>(() => read(fieldKey));
  const [dragging, setDragging] = useState<'column' | 'row' | null>(null);
  const latest = useRef(layout);
  latest.current = layout;

  useEffect(() => { setLayout(read(fieldKey)); }, [fieldKey]);

  const persist = useCallback((next: QuickLayout) => {
    try { localStorage.setItem(storageKey(fieldKey), JSON.stringify(next)); } catch { /* 隐私模式 */ }
  }, [fieldKey]);

  /** 竖着拖：改两栏的分界（占工作区宽度的百分比）。 */
  const startColumnDrag = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const box = workRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    e.preventDefault();
    setDragging('column');
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - box.left) / box.width) * 100;
      setLayout((prev) => ({ ...prev, split: clamp(pct, MIN_SPLIT, MAX_SPLIT) }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDragging(null);
      persist(latest.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [persist, workRef]);

  /** 横着拖：改历史区的高度（把手在历史区上沿，往上拖 = 变高）。 */
  const startRowDrag = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const body = workRef.current?.parentElement;
    const box = body?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    setDragging('row');
    const onMove = (ev: PointerEvent) => {
      const h = box.bottom - ev.clientY;
      setLayout((prev) => ({ ...prev, historyH: clamp(h, MIN_HISTORY_H, Math.max(MIN_HISTORY_H, box.height - 200)) }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDragging(null);
      persist(latest.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [persist, workRef]);

  const setCollapsed = useCallback((collapsed: boolean) => {
    setLayout((prev) => {
      const next = { ...prev, collapsed };
      persist(next);
      return next;
    });
  }, [persist]);

  return { layout, dragging, startColumnDrag, startRowDrag, setCollapsed };
}
