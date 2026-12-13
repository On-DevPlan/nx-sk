// 侧栏宽度拖拽手感（纯函数）——指针位移 → 目标模式 + 目标宽度。
//
// #34 对齐 nx-kv 的三段手感（参考 nx-kv components/sidebar/width-drag.ts）：
//   展开态：> 下限跟手；下限-34px 吸附带锁死下限；再窄实时切 icon 轨；压过屏左 24px → 完全隐藏
//   icon 轨：右拖过 120px 实时展开；左拖过 24px → 完全隐藏
// 事件监听与提示气泡留在 useSidebarShell.ts；判定单独成纯函数，
// 迟滞 / 吸附带 / 隐藏线这些手感常量不再散落在事件回调里，也便于单测钉死。
//
// 迟滞（防抖动）：展开→收起看 floor-34，收起→展开要回到 floor——指针在边界上来回
// 不会反复切模式（aside 与轨是同一棵 DOM 的两个可见性开关，但每次切换仍是可见的形态跳变）。

/** 展开态名义下限（px）：到此为止是「贴边」，再窄切 icon 轨。 */
export const SB_MIN_PX = 200;
/** 阻尼行程（px）：下限之下这一段是吸附带（锁死下限），越过才切 icon 轨。 */
export const SB_DETENT_PX = 34;
/** 从 icon 轨起拖的展开阈值（px）：右拖过这条线才实时展开。 */
export const SB_REOPEN_PX = 120;
/** 再往左压过这条线（px）→ 完全隐藏。 */
export const SB_HIDE_PX = 24;
/** 展开态宽度上限（px）：nx-sk 自己的上限（拖不进内容区）。 */
export const SB_MAX_PX = 420;
/** icon 轨宽（px）：与 .sb-rail 同值（nx-kv RAIL_PX 同口径）。 */
export const SB_RAIL_PX = 52;

/** 拖拽过程中的侧栏模式。 */
export type SbWidthMode = 'expanded' | 'collapsed' | 'hidden';

/** 拖拽阶段：free 跟手 / detent 吸附带锁死 / collapse 越线切轨 / hold 停在轨 / reopen 拖回展开 / hide 完全隐藏。 */
export type SbDragPhase = 'free' | 'detent' | 'collapse' | 'hold' | 'reopen' | 'hide';

/** 一次拖拽会话的状态。 */
export interface SbDragState {
  mode: SbWidthMode;
  /**
   * 坐标空间：起拖点是展开态还是 icon 轨。
   * expanded = 位移从展开态的实际宽起算（下限按实际宽缩放）；rail = 从轨道宽起算。
   */
  origin: 'expanded' | 'rail';
  /** 起拖时侧栏的实际渲染宽（px）——目标宽从它线性映射。 */
  basePx: number;
  /** 展开态下限（px）：常规窗口 200；起拖时已经更窄则取实际宽（右移只增不减）。 */
  floor: number;
  /** 越过它切 icon 轨（= 下限 - 阻尼行程）。 */
  collapseAt: number;
}

/** 一次判定的结果：width 为 null = 不改宽度（只切模式）。 */
export interface SbDragStep {
  state: SbDragState;
  width: number | null;
  phase: SbDragPhase;
}

/** 开一次拖拽会话。hidden 态没有可量起点，调用方保证不会以 hidden 起拖。 */
export function startSbWidthDrag(origin: 'expanded' | 'rail', basePx: number): SbDragState {
  if (origin === 'expanded') {
    // 窄窗口下实际宽本就不足 200：下限取它自己，右移只会变宽（nx-kv 窄窗闪屏教训）。
    const floor = Math.min(basePx, SB_MIN_PX);
    return { mode: 'expanded', origin, basePx, floor, collapseAt: floor - SB_DETENT_PX };
  }
  // 从 icon 轨起拖：轨道自身 52px，右拖过 120 才展开。
  return { mode: 'collapsed', origin, basePx, floor: SB_MIN_PX, collapseAt: SB_HIDE_PX };
}

/** 一次 pointermove 的判定。坐标全程以起拖点为基准（target = basePx + delta），切模式不重锚。 */
export function stepSbWidthDrag(state: SbDragState, startX: number, clientX: number): SbDragStep {
  const target = state.basePx + (clientX - startX);

  if (state.origin === 'rail') {
    // icon 轨起手：右拖过 120 才展开；左拖过 24 完全隐藏。
    if (target >= SB_REOPEN_PX) {
      return {
        state: { ...state, mode: 'expanded' },
        width: Math.max(state.floor, target),
        phase: 'reopen',
      };
    }
    if (target >= SB_HIDE_PX) {
      return { state, width: null, phase: 'hold' };
    }
    return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
  }

  // ── 展开态起手 ──
  if (state.mode === 'expanded') {
    if (target >= state.floor) {
      return { state, width: target, phase: 'free' };
    }
    if (target >= state.collapseAt) {
      return { state, width: state.floor, phase: 'detent' }; // 吸附带：锁死下限
    }
    if (target >= SB_HIDE_PX) {
      return { state: { ...state, mode: 'collapsed' }, width: null, phase: 'collapse' };
    }
    return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
  }

  // 已切出去（icon 轨 / 隐藏）：必须拖回下限才回来——死区防抖。
  if (target >= state.floor) {
    return { state: { ...state, mode: 'expanded' }, width: target, phase: 'free' };
  }
  if (target >= SB_HIDE_PX) {
    return { state: { ...state, mode: 'collapsed' }, width: null, phase: 'collapse' };
  }
  return { state: { ...state, mode: 'hidden' }, width: null, phase: 'hide' };
}
