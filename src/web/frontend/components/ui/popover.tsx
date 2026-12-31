// 通用悬浮层壳（任务 #207/208 K4）：portal 到 body、锚定触发元素、视口夹紧、
// 下方不够自动上翻、点外关闭、Esc 捕获关闭（有二级时先退一级）、Tab 焦点圈在浮层内、
// 关闭后焦点归还给打开它的元素。
//
// 现在只有 table 字段的字段配置 / 视图配置 / 筛选 / 排序 / 分组 / 行高 / 填色 / 列头菜单
// 共用这一套（B1）。其它字段将来要用也直接 import 这里，不再各写一套。
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../asset/icon/index.tsx';

export interface PopoverAnchor {
  left: number;
  top: number;
  bottom: number;
  right?: number;
}

export interface PopoverProps {
  anchor: PopoverAnchor;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  maxHeight?: number;
  className?: string;
  label?: string;
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

type BackFn = (() => void) | null;
const BackCtx = createContext<(fn: BackFn) => void>(() => {});

/** 面板里的二级页面把自己「退回一级」的动作登记给浮层：Esc / 返回按钮共用同一份。
 *  fn 为 null 时（一级）必须登记 null，否则 Esc 会被空回调吃掉、浮层关不掉（任务 #210 实测）。 */
export function usePopoverBack(fn: BackFn): void {
  const setBack = useContext(BackCtx);
  const ref = useRef<BackFn>(fn);
  ref.current = fn;
  const active = !!fn;
  useEffect(() => {
    setBack(active ? (() => { ref.current?.(); }) : null);
    return () => setBack(null);
  }, [setBack, active]);
}

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

export function Popover({ anchor, onClose, children, width = 300, maxHeight = 520, className, label = '浮层' }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const backRef = useRef<BackFn>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const setBack = useCallback((fn: BackFn) => { backRef.current = fn; }, []);

  const place = (h: number): PopoverPos => {
    const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    const left = Math.max(8, Math.min(anchor.left - 12, vw - width - 8));
    const below = vh - anchor.bottom - 8;
    const above = anchor.top - 8;
    const openUp = below < Math.min(h, 240) && above > below;
    return openUp
      ? { left, bottom: vh - anchor.top + 6, maxHeight: Math.max(160, Math.min(above, maxHeight)) }
      : { left, top: anchor.bottom + 6, maxHeight: Math.max(160, Math.min(below, maxHeight)) };
  };
  const [pos, setPos] = useState<PopoverPos>(() => place(240));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = place(el.offsetHeight);
    setPos((cur) => (cur.top === next.top && cur.bottom === next.bottom && cur.left === next.left && cur.maxHeight === next.maxHeight ? cur : next));
    // place 只依赖 anchor 与 width（与旧实现同一口径）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, width]);

  // 关闭后把焦点还给打开浮层的那颗按钮 / 单元格（B9）。
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const panel = ref.current;
    restoreRef.current = active && active !== document.body ? active : null;
    return () => {
      const el = restoreRef.current;
      if (!el || !document.contains(el)) return;
      const now = document.activeElement;
      if (now === document.body || now === null || panel?.contains(now)) el.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const target = e.target as Node | null;
      if (target && el.contains(target)) return;
      // 触发元素自己标了 data-popover-ignore（如单选格：浮层开着时点它内部的 × 清空值）→ 不当作「点外」。
      if (target && (target as Element).closest?.('[data-popover-ignore]')) return;
      // 浮层里的输入控件（如 antd 之类）如果自己挂了 portal，这里照旧关闭——table 不用嵌套 portal。
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (backRef.current) backRef.current();
        else onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const el = ref.current;
      if (!el) return;
      const list = focusables(el);
      if (!list.length) { e.preventDefault(); el.focus(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const cur = document.activeElement as HTMLElement | null;
      if (!cur || !el.contains(cur)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <BackCtx.Provider value={setBack}>
      <div
        className={`tbl-pop${className ? ` ${className}` : ''}`}
        ref={ref}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        style={{ ...pos, width }}
      >
        {children}
      </div>
    </BackCtx.Provider>,
    document.body,
  );
}

/** 浮层头部：二级带 `←` 返回，一级只有标题；标题后可选 `?` 帮助图标（#214 照飞书筛选/排序/分组/填色面板）；右侧恒有关闭 `×`。 */
export function PopoverHead({ title, onBack, onClose, right, help }: {
  title: ReactNode;
  onBack?: () => void;
  onClose: () => void;
  right?: ReactNode;
  help?: boolean;
}) {
  return (
    <div className="tbl-pophd">
      {onBack ? (
        <button type="button" className="tbl-iconbtn tbl-back" onClick={onBack} title="返回上一级" aria-label="返回上一级">
          <Icon name="chevron" size="lg" className="tbl-rot-l" />
        </button>
      ) : null}
      <strong className="tbl-poptitle nowrap">{title}</strong>
      {help ? <span className="tbl-help" aria-hidden>?</span> : null}
      <span className="grow" />
      {right}
      <button type="button" className="tbl-iconbtn tbl-popx" onClick={onClose} title="关闭（Esc）" aria-label="关闭">
        <Icon name="x" size="lg" />
      </button>
    </div>
  );
}
