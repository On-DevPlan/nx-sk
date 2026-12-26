// 侧栏的两种动效态（任务 #175 从 index.tsx 拆出，行数预算）：
//   1. 折叠 / 展开过渡（对照视频「② 平滑折叠侧边栏」）：临时宽度 animW + 内容淡出淡入；
//      collapsing 走 sbW → 52px，到点再切 collapsed（轨道接棒）；opening 从 52px → sbW，
//      宿主（flex）宽度同步变化，右侧内容跟着伸缩。prefers-reduced-motion 时直接切态。
//   2. icon 轨的悬浮式二级菜单（对照视频「④ 浮出式菜单」）：railPeek 只是临时浮层，
//      不改持久化的三态；悬停延迟打开、移开宽限收起、Esc 关闭由这里统一管。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SbState } from './index.ts';
import { SB_RAIL_PX } from './sbWidthDrag.ts';

/** 折叠 / 展开过渡时长（ms），与 styles.css 里 .sb-anim 的 width 过渡同值。 */
export const SB_COLLAPSE_MS = 220;
/** 收起为 icon 轨后，悬停「目录」图标多久浮出二级菜单（避免掠过误触）。 */
export const RAIL_PEEK_OPEN_MS = 140;
/** 鼠标离开轨道 / 浮层后的收起宽限（ms），跨过轨道与浮层之间的缝。 */
export const RAIL_PEEK_CLOSE_MS = 180;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export interface SidebarMotion {
  /** 过渡中的侧栏宽度（null = 不在过渡）。 */
  animW: number | null;
  /** 过渡样式类：sb-collapsing 内容淡出 / sb-opening 内容淡入。 */
  animCls: '' | 'sb-collapsing' | 'sb-opening';
  /** 按钮用的三态入口：expanded ↔ collapsed 会走过渡，其余（hidden）直通。 */
  requestSbState: (next: SbState) => void;
  /** 带过渡地切回展开（浮层头部的「展开侧栏（固定入布局）」也走这里）。 */
  expandAnimated: () => void;
  /** 收起态轨上浮层是否打开（临时态，不落盘）。 */
  railPeek: boolean;
  openRailPeekNow: () => void;
  enterRailDir: () => void;
  leaveRailDir: () => void;
  closeRailPeekNow: () => void;
  clearPeekTimer: () => void;
}

export function useSidebarMotion(opts: {
  sbState: SbState;
  sbW: number;
  onSbState: (next: SbState) => void;
}): SidebarMotion {
  const { sbState, sbW, onSbState } = opts;

  // ── 1. 折叠 / 展开过渡 ──
  const [animW, setAnimW] = useState<number | null>(null);
  const [animCls, setAnimCls] = useState<'' | 'sb-collapsing' | 'sb-opening'>('');
  const animTimer = useRef<number | null>(null);
  const animRaf = useRef<number | null>(null);
  const clearAnim = useCallback(() => {
    if (animTimer.current !== null) { window.clearTimeout(animTimer.current); animTimer.current = null; }
    if (animRaf.current !== null) { cancelAnimationFrame(animRaf.current); animRaf.current = null; }
  }, []);
  useEffect(() => clearAnim, [clearAnim]);

  const collapseAnimated = useCallback(() => {
    if (animTimer.current !== null) return; // 动画中不接二连三
    if (prefersReducedMotion()) { onSbState('collapsed'); return; }
    setAnimCls('sb-collapsing');
    setAnimW(sbW);
    animRaf.current = requestAnimationFrame(() => {
      animRaf.current = requestAnimationFrame(() => {
        animRaf.current = null;
        setAnimW(SB_RAIL_PX);
      });
    });
    animTimer.current = window.setTimeout(() => {
      animTimer.current = null;
      setAnimCls('');
      setAnimW(null);
      onSbState('collapsed');
    }, SB_COLLAPSE_MS);
  }, [sbW, onSbState]);

  const expandAnimated = useCallback(() => {
    if (animTimer.current !== null) return;
    if (prefersReducedMotion()) { onSbState('expanded'); return; }
    onSbState('expanded');
    setAnimCls('sb-opening');
    setAnimW(SB_RAIL_PX);
    animRaf.current = requestAnimationFrame(() => {
      animRaf.current = requestAnimationFrame(() => {
        animRaf.current = null;
        setAnimW(sbW);
      });
    });
    animTimer.current = window.setTimeout(() => {
      animTimer.current = null;
      setAnimCls('');
      setAnimW(null);
    }, SB_COLLAPSE_MS);
  }, [sbW, onSbState]);

  const requestSbState = useCallback((next: SbState) => {
    if (next === sbState) return;
    if (next === 'collapsed' && sbState === 'expanded') { collapseAnimated(); return; }
    if (next === 'expanded' && sbState === 'collapsed') { expandAnimated(); return; }
    onSbState(next);
  }, [sbState, collapseAnimated, expandAnimated, onSbState]);

  // ── 2. icon 轨的悬浮式二级菜单 ──
  const [railPeek, setRailPeek] = useState(false);
  const peekTimer = useRef<number | null>(null);
  const clearPeekTimer = useCallback(() => {
    if (peekTimer.current !== null) { window.clearTimeout(peekTimer.current); peekTimer.current = null; }
  }, []);
  useEffect(() => () => { if (peekTimer.current !== null) window.clearTimeout(peekTimer.current); }, []);
  const openRailPeekNow = useCallback(() => {
    clearPeekTimer();
    if (sbState === 'collapsed') setRailPeek(true);
  }, [clearPeekTimer, sbState]);
  const enterRailDir = useCallback(() => {
    clearPeekTimer();
    if (sbState !== 'collapsed' || railPeek) return;
    peekTimer.current = window.setTimeout(() => { peekTimer.current = null; setRailPeek(true); }, RAIL_PEEK_OPEN_MS);
  }, [clearPeekTimer, sbState, railPeek]);
  const leaveRailDir = useCallback(() => {
    clearPeekTimer();
    if (sbState !== 'collapsed' || !railPeek) return;
    peekTimer.current = window.setTimeout(() => { peekTimer.current = null; setRailPeek(false); }, RAIL_PEEK_CLOSE_MS);
  }, [clearPeekTimer, sbState, railPeek]);
  const closeRailPeekNow = useCallback(() => {
    clearPeekTimer();
    setRailPeek(false);
  }, [clearPeekTimer]);
  useEffect(() => {
    if (sbState === 'collapsed') return;
    clearPeekTimer();
    setRailPeek(false);
  }, [sbState, clearPeekTimer]);
  useEffect(() => {
    if (!railPeek) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setRailPeek(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [railPeek]);

  return {
    animW, animCls, requestSbState, expandAnimated,
    railPeek, openRailPeekNow, enterRailDir, leaveRailDir, closeRailPeekNow, clearPeekTimer,
  };
}
