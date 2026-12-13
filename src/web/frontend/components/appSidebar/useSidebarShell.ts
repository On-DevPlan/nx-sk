// 侧栏三态壳的交互逻辑（#33 · V2 设计稿落地）：从 AppSidebar 拆出，行数预算原因。
//
// 覆盖三件事：
//   1. 右缘两档拖拽（展开 ↔ 52px icon 轨；无吸附带 / 气泡，隐藏只走按钮）
//   2. hidden 态浮层的外点 / Esc 收回
//   3. Ctrl+K 聚焦侧栏搜索（hidden 态先开浮层，轨态先展开）
//
// 状态机与落盘（expanded / collapsed / hidden）在 App，本 hook 只吃状态与回调。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputRef } from 'antd';
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import type { SbState } from './index.ts';

const SB_W_KEY = 'nx-sk-sidebar-w';
const SB_W_DEFAULT = 264;
const SB_W_MIN = 200;
const SB_W_MAX = 420;
/** icon 轨宽度（V2 设计稿口径，与 nx-kv 的 RAIL_PX 同值）。 */
const RAIL_PX = 52;
/** 从轨往右拖过这条线（px）→ 实时展开。 */
const SB_RAIL_EXPAND_PX = 120;

function loadSbW(): number {
  try {
    const n = Number(localStorage.getItem(SB_W_KEY));
    return Number.isFinite(n) && n >= SB_W_MIN && n <= SB_W_MAX ? n : SB_W_DEFAULT;
  } catch {
    return SB_W_DEFAULT;
  }
}

export interface SidebarShell {
  sbW: number;
  dragSb: boolean;
  startSbDrag: (e: ReactMouseEvent<HTMLDivElement>) => void;
  resetSbW: () => void;
  searchRef: RefObject<InputRef | null>;
}

export function useSidebarShell(opts: {
  sbState: SbState;
  floatOpen: boolean;
  onSbState: (next: SbState) => void;
  onFloatOpen: (open: boolean) => void;
}): SidebarShell {
  const { sbState, floatOpen, onSbState, onFloatOpen } = opts;

  // —— 右缘拖拽（V2 两档手感）——
  const [sbW, setSbW] = useState(loadSbW);
  const sbWRef = useRef(sbW);
  const [dragSb, setDragSb] = useState(false);
  const dragOriginRef = useRef<SbState>('expanded');
  // 拖拽 / 全局快捷键监听里要读「当下」的三态与浮层态：走 ref，不重挂监听。
  const stateRef = useRef<SbState>(sbState);
  const floatRef = useRef(floatOpen);
  useEffect(() => { stateRef.current = sbState; }, [sbState]);
  useEffect(() => { floatRef.current = floatOpen; }, [floatOpen]);

  const startSbDrag = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || stateRef.current === 'hidden') return;
    e.preventDefault();
    dragOriginRef.current = stateRef.current;
    setDragSb(true);
  }, []);

  useEffect(() => {
    if (!dragSb) return undefined;
    const origin = dragOriginRef.current;
    const applyW = (px: number) => {
      const w = Math.round(Math.min(SB_W_MAX, Math.max(SB_W_MIN, px)));
      sbWRef.current = w;
      setSbW(w);
    };
    const move = (ev: MouseEvent) => {
      if (origin === 'collapsed') {
        // 从轨出发：右拖过 120px 实时展开（宽度跟指针），拖回线内回轨
        if (ev.clientX > SB_RAIL_EXPAND_PX) {
          if (stateRef.current !== 'expanded') onSbState('expanded');
          applyW(ev.clientX);
        } else if (stateRef.current !== 'collapsed') {
          onSbState('collapsed');
        }
      } else if (ev.clientX <= RAIL_PX + 8) {
        // 从展开出发：压到轨宽附近切轨
        if (stateRef.current !== 'collapsed') onSbState('collapsed');
      } else {
        if (stateRef.current !== 'expanded') onSbState('expanded');
        applyW(ev.clientX);
      }
    };
    const up = () => {
      setDragSb(false);
      try { localStorage.setItem(SB_W_KEY, String(sbWRef.current)); } catch { /* 隐私模式 */ }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.classList.add('col-resizing');
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
    };
  }, [dragSb, onSbState]);

  const resetSbW = useCallback(() => {
    sbWRef.current = SB_W_DEFAULT;
    setSbW(SB_W_DEFAULT);
    try { localStorage.setItem(SB_W_KEY, String(SB_W_DEFAULT)); } catch { /* 隐私模式 */ }
    // V2 口径：双击拖拽线 = 恢复默认宽 + 回展开态（轨上双击直接展开）
    if (stateRef.current === 'collapsed') onSbState('expanded');
  }, [onSbState]);

  // —— hidden 态浮层：点浮层外 / Esc 收回，回到左缘小圆钮 ——
  useEffect(() => {
    if (!floatOpen) return undefined;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      // antd 的下拉菜单挂在 body 门户里：菜单内点击算浮层内，否则菜单动作会被收层吞掉
      if (t?.closest?.('.sb-float, .ant-dropdown, .ant-popover, .ant-tooltip')) return;
      onFloatOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFloatOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [floatOpen, onFloatOpen]);

  // —— Ctrl+K：焦点交给侧栏搜索（hidden 态先开浮层，轨态先展开）——
  const searchRef = useRef<InputRef>(null);
  const focusSearch = useCallback(() => {
    // 刚从 display:none 显形时 focus 不生效，让过一帧再聚焦
    window.setTimeout(() => searchRef.current?.focus(), 60);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (stateRef.current === 'hidden') {
        if (!floatRef.current) onFloatOpen(true);
        focusSearch();
      } else if (stateRef.current === 'collapsed') {
        onSbState('expanded');
        focusSearch();
      } else {
        focusSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSbState, onFloatOpen, focusSearch]);

  return { sbW, dragSb, startSbDrag, resetSbW, searchRef };
}
