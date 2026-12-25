// 侧栏三态壳的交互逻辑（#33 落地，#34 对齐 nx-kv 手感）：从 AppSidebar 拆出，行数预算原因。
//
// 覆盖四件事：
//   1. 右缘三段拖拽（nx-kv width-drag 口径）：展开态下限吸附带锁死 + 越线实时切轨 +
//      压过屏左 24px 直达隐藏；轨态右拖 120px 实时展开；判定在 sbWidthDrag.ts（纯函数）
//   2. hidden 态：屏幕左缘 10px 热区 hover 浮出面板，移开 180ms 宽限后收起（无按钮入口）
//   3. Esc 收浮层兜底；浮层里点条目 / 导航由组件侧顺手收层
//   4. Ctrl+K 聚焦侧栏搜索（hidden 态先开浮层，轨态先展开）
//
// 状态机与落盘（expanded / collapsed / hidden）在 App，本 hook 只吃状态与回调。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputRef } from 'antd';
import type { MouseEvent as ReactMouseEvent, MutableRefObject } from 'react';
import type { SbState } from './index.ts';
import {
  SB_MAX_PX, SB_RAIL_PX, startSbWidthDrag, stepSbWidthDrag,
} from './sbWidthDrag.ts';
import type { SbDragPhase, SbDragState } from './sbWidthDrag.ts';

const SB_W_KEY = 'nx-sk-sidebar-w';
// 用户评审 N04（note：左侧宽度没有充分利用）：默认宽 264 → 280，长条目标题少截一截；
// 实际宽度仍以拖拽 / localStorage 为准（双击把手恢复到这个默认值）。
const SB_W_DEFAULT = 280;
const SB_W_MIN = 200;
/** hidden 态热区：屏幕左缘这条宽度内 hover → 浮出目录面板（nx-kv HOT_PX 同值）。 */
const SB_HOT_PX = 10;
/** 鼠标移出浮层后的收起宽限（ms），跨过浮层与热区之间的缝（nx-kv FLOAT_CLOSE_MS 同值）。 */
const SB_FLOAT_CLOSE_MS = 180;

function loadSbW(): number {
  try {
    const n = Number(localStorage.getItem(SB_W_KEY));
    return Number.isFinite(n) && n >= SB_W_MIN && n <= SB_MAX_PX ? n : SB_W_DEFAULT;
  } catch {
    return SB_W_DEFAULT;
  }
}

/** 拖拽阶段（驱动提示气泡与拖拽线配色）：idle 无拖拽。 */
export type SbShellDragPhase = 'idle' | SbDragPhase;

export interface SidebarShell {
  sbW: number;
  dragSb: boolean;
  /** 拖拽阶段：拖拽线配色与「松手完成展开」气泡跟着走。 */
  dragPhase: SbShellDragPhase;
  startSbDrag: (e: ReactMouseEvent<HTMLDivElement>) => void;
  resetSbW: () => void;
  searchRef: MutableRefObject<InputRef | null>;
  /** 浮层（hidden 态的 aside）元素引用：热区判定要知道指针是否在浮层内。 */
  floatRef: MutableRefObject<HTMLElement | null>;
}

export function useSidebarShell(opts: {
  sbState: SbState;
  floatOpen: boolean;
  onSbState: (next: SbState) => void;
  onFloatOpen: (open: boolean) => void;
}): SidebarShell {
  const { sbState, floatOpen, onSbState, onFloatOpen } = opts;

  // —— 右缘拖拽（nx-kv 三段手感）——
  const [sbW, setSbW] = useState(loadSbW);
  const sbWRef = useRef(sbW);
  const [dragSb, setDragSb] = useState(false);
  const [dragPhase, setDragPhase] = useState<SbShellDragPhase>('idle');
  const dragSessionRef = useRef<SbDragState | null>(null);
  const dragStartXRef = useRef(0);
  // 热区监听要读「当下」的三态 / 浮层 / 拖拽：走 ref，不重挂监听。
  const stateRef = useRef<SbState>(sbState);
  const floatRef0 = useRef(floatOpen);
  const draggingRef = useRef(false);
  useEffect(() => { stateRef.current = sbState; }, [sbState]);
  useEffect(() => { floatRef0.current = floatOpen; }, [floatOpen]);
  const floatRef = useRef<HTMLElement | null>(null);
  const startSbDrag = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || stateRef.current === 'hidden') return;
    e.preventDefault();
    const origin = stateRef.current === 'collapsed' ? 'rail' : 'expanded';
    // 手感状态：展开态起手用展开空间（下限按实际宽缩放），icon 轨起手用轨道空间。
    // 会话放 ref：上一场拖拽 pointerup 丢了时，重开一场必须**重置**旧会话
    // （闭包里固化会话会按旧起点/旧空间判定，实测宽度直接跳满）。
    dragSessionRef.current = startSbWidthDrag(origin, origin === 'rail' ? SB_RAIL_PX : sbWRef.current);
    dragStartXRef.current = e.clientX;
    draggingRef.current = true;
    setDragSb(true);
    // 拖拽期给全局挂「左右箭头」光标（.sb-resizer 只覆盖那 12px 命中区）。
    // 只在**本组件的会话活着时**挂：别的组件（条目列 .col-splitter / 右栏大纲 / 附件袋）
    // 用的是同一个类名，谁都别替谁摘。
    document.body.classList.add('col-resizing');
  }, []);

  // move/up 常驻挂 window（会话为空时 no-op）：拖拽中跨形态 aside 只翻可见性，
  // window 监听不受影响；会话在 startSbDrag 里创建，mouseup / pointercancel 收尾。
  useEffect(() => {
    const move = (ev: MouseEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      const step = stepSbWidthDrag(session, dragStartXRef.current, ev.clientX);
      dragSessionRef.current = step.state;
      if (step.width !== null) {
        const w = Math.round(Math.min(SB_MAX_PX, step.width));
        sbWRef.current = w;
        setSbW(w);
        if (stateRef.current !== 'expanded') onSbState('expanded');
      } else if (step.state.mode === 'collapsed') {
        if (stateRef.current !== 'collapsed') onSbState('collapsed');
      } else if (step.state.mode === 'hidden') {
        if (stateRef.current !== 'hidden') onSbState('hidden');
      }
      // 拖拽阶段实时同步：拖拽线配色跟 detent/cross 走，轨上右拖时冒「松手完成展开」气泡。
      setDragPhase(step.phase);
    };
    const up = () => {
      if (!dragSessionRef.current) return;
      dragSessionRef.current = null;
      draggingRef.current = false;
      setDragSb(false);
      setDragPhase('idle');
      // 只摘自己挂的：会话为空说明这次 mouseup 根本不是本组件的拖拽，
      // 别的组件（条目列 / 大纲 / 附件袋的 splitter）正用着同一个类名。
      document.body.classList.remove('col-resizing');
      try { localStorage.setItem(SB_W_KEY, String(sbWRef.current)); } catch { /* 隐私模式 */ }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('pointercancel', up);
    // 在窗口外松手时 mouseup 收不到（指针已离开文档）——靠 blur 兜底收尾，
    // 否则 col-resizing 标记会留在 body 上，全站光标卡成左右箭头。
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
      // effect 卸载时拖拽还在进行（如组件换新）：摘标记，别把热区误伤
      if (dragSessionRef.current) {
        dragSessionRef.current = null;
        draggingRef.current = false;
        setDragPhase('idle');
        document.body.classList.remove('col-resizing');
      }
    };
  }, [onSbState]);

  // 拖拽期才把 body 挂上 col-resizing（#42）：move/up 监听是常驻的（会话空时 no-op），
  // 全局拖拽光标不能再跟着上面那个 effect 挂/摘——否则页面一打开就恒为分割线的拖拽光标，
  // 连侧栏面板内部（树行、头部）也是 col-resize（#42 用户报的现象）。
  useEffect(() => {
    if (!dragSb) return undefined;
    document.body.classList.add('col-resizing');
    return () => { document.body.classList.remove('col-resizing'); };
  }, [dragSb]);

  const resetSbW = useCallback(() => {
    sbWRef.current = SB_W_DEFAULT;
    setSbW(SB_W_DEFAULT);
    try { localStorage.setItem(SB_W_KEY, String(SB_W_DEFAULT)); } catch { /* 隐私模式 */ }
    // 双击拖拽线 = 恢复默认宽 + 回展开态（轨上双击直接展开）
    if (stateRef.current === 'collapsed') onSbState('expanded');
  }, [onSbState]);

  // —— hidden 态：屏幕左缘热区（nx-kv 口径）。不用实体热区元素（会挡住内容最左缘的点击），
  // 挂 window mousemove 按坐标判：x ≤ 10 或指针在浮层内 → 保持浮出；离开则宽限后收起。
  // antd 的下拉菜单挂在 body 门户里：指针在菜单上也算「在浮层内」，否则菜单动作会被收层吞掉。
  useEffect(() => {
    if (sbState !== 'hidden') return undefined;
    let timer: number | null = null;
    const move = (e: MouseEvent) => {
      if (draggingRef.current) return;
      const el = floatRef.current;
      const r = el ? el.getBoundingClientRect() : null;
      const inFloat = (!!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
        || !!(e.target as HTMLElement | null)?.closest?.('.ant-dropdown, .ant-popover, .ant-tooltip');
      if (e.clientX <= SB_HOT_PX || inFloat) {
        if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
        if (!floatRef0.current) onFloatOpen(true);
      } else if (timer === null) {
        timer = window.setTimeout(() => {
          timer = null;
          onFloatOpen(false);
        }, SB_FLOAT_CLOSE_MS);
      }
    };
    window.addEventListener('mousemove', move);
    return () => {
      window.removeEventListener('mousemove', move);
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
  }, [sbState, onFloatOpen]);

  // —— Esc 收浮层兜底（热区 hover 收层之外给键盘用户留一条路）——
  useEffect(() => {
    if (!floatOpen) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFloatOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [floatOpen, onFloatOpen]);

  // —— Ctrl+K：焦点交给侧栏搜索（hidden 态先开浮层，轨态先展开）——
  const searchRef = useRef<InputRef | null>(null);
  const focusSearch = useCallback(() => {
    // 刚从 display:none 显形时 focus 不生效，让过一帧再聚焦
    window.setTimeout(() => searchRef.current?.focus(), 60);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (stateRef.current === 'hidden') {
        if (!floatRef0.current) onFloatOpen(true);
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

  return { sbW, dragSb, dragPhase, startSbDrag, resetSbW, searchRef, floatRef };
}
