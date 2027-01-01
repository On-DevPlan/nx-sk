// 任务 #93：画布键盘对齐 NX-PG 的 shortcutKeysEngine（第 8 轮全量对照后的四项修复之一）。
//
// 为什么单独一个文件：CanvasStage.tsx 已经很满，键盘这一族（全选 / 方向导航 / 键盘移动 /
// 进编辑）自成一套语义，拆出来读得动。手势在 canvasPointer.ts，创建在 useCanvasCreate.ts，
// 键盘在这里——与 NX-PG 的 Controller 家族同构。
//
// 逐条对齐的 NX-PG 键位（shortcutKeysRegister.tsx，行号见 .tool/93/四维度全量差异清单.md）：
//   C-a              → selectAll（register:1240-1260）：全选所有节点与连线
//   arrow*           → selectChangeEngine（selectChangeEngine.tsx:13-90）：
//                      从当前选中节点出发，同一条带（垂直/水平方向上矩形有交叠）里挑最近，
//                      条带没有就 45° 扇形（|横向|≥|纵向|）里挑最近的中心
//   S-arrow*         → selectAdditional*（register:1047-1086）：保留现有选中，追加邻居
//   C-arrow*         → move*SelectedEntities（register:1088-1144 → StageEntityMoveManager.tsx:74-91）：
//                      按住期间持续移动（加速 → 匀速），松开衰减停下后一次性落盘
//   C-A-arrow*       → jumpMove*（register:1146-1186）：立刻跳 ±100
//   C-enter          → editEntityDetails（register:1189-1198）：nx-sk 的对应物 = 就地改名
//
// 守卫与 NX-PG 的 shouldProcessKeyboardEvent（KeyBindsUI.tsx:485-496）同口径：
//   焦点在 INPUT / TEXTAREA / contenteditable → 全部不触发；
//   就地改名中 / 右键菜单开着（isLocked）→ 全部不触发；
//   A-arrow（Alt+方向）不在这里抢——它是 useCanvasCreate 的「朝方向建块」。
import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { CanvasLayout } from '../../../../shared/model.ts';
import type { CanvasNode } from '../../../../shared/canvasLayout.ts';
import type { Point } from '../../../../shared/canvasGestures.ts';
import type { CanvasSelection } from './canvasPointer.ts';

/** NX-PG jumpMove 的步长（register:1146-1186，±100）。 */
const JUMP_MOVE_PX = 100;
/** 键盘持续移动：每帧加速度与上限（近似 NX-PG 的加速/衰减手感）。 */
const MOVE_ACCEL = 2;
const MOVE_MAX = 16;
const MOVE_DECAY = 0.8;
const MOVE_STOP_EPS = 0.3;

const DIRECTIONS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/** 焦点在可编辑元素里 = 键盘归输入框（NX-PG KeyBindsUI.shouldProcessKeyboardEvent 同口径）。 */
function inEditable(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export interface CanvasKeyboardRefs {
  nodesRef: MutableRefObject<CanvasNode[]>;
  layoutRef: MutableRefObject<CanvasLayout>;
  selectionRef: MutableRefObject<CanvasSelection>;
  selectedRef: MutableRefObject<string>;
}

export interface CanvasKeyboardHandlers {
  schedule: () => void;
  /** 键盘移动收尾：把位置写回（与节点拖动同一条 commit 链路）。 */
  commit: (kind?: 'all' | 'camera') => void;
  /** 就地改名中 / 右键菜单开着。 */
  isLocked: () => boolean;
  onSelect: (key: string) => void;
  /** 改选中集合（canvasPointer 的 setSelection，含探针同步）。 */
  setSelection: (next: CanvasSelection, primary?: string) => void;
  /** 就地改名编辑器（useCanvasCreate.renameAt，与右键菜单同一份）。 */
  renameAt: (key: string) => void;
}

/**
 * NX-PG selectChangeEngine.navigateInDirection 的 nx-sk 版（无 Section，单层）：
 * 先在同向条带（垂直于移动方向的矩形有交叠）里挑最近，条带空了退 45° 扇形
 * （垂直偏移量不超过横向偏移量），都没有返回 null。
 */
function pickNeighbor(nodes: CanvasNode[], anchor: CanvasNode, dir: Point): CanvasNode | null {
  const horizontal = dir.x !== 0;
  const aCx = anchor.x + anchor.width / 2;
  const aCy = anchor.y + anchor.height / 2;
  const candidates = nodes.filter((n) => n.key !== anchor.key);
  // 条带：垂直方向的矩形范围有交叠，且主方向确实往前
  const strip = candidates.filter((n) => {
    const primary = horizontal ? (n.x - anchor.x) * dir.x : (n.y - anchor.y) * dir.y;
    if (primary <= 0) return false;
    if (horizontal) return n.y < anchor.y + anchor.height && n.y + n.height > anchor.y;
    return n.x < anchor.x + anchor.width && n.x + n.width > anchor.x;
  });
  if (strip.length) {
    return strip.reduce((best, n) => {
      const dN = horizontal ? Math.abs(n.x - anchor.x) : Math.abs(n.y - anchor.y);
      const dB = horizontal ? Math.abs(best.x - anchor.x) : Math.abs(best.y - anchor.y);
      return dN < dB ? n : best;
    });
  }
  // 45° 扇形：垂直偏移量不超过主方向偏移量
  const fan = candidates.filter((n) => {
    const dp = horizontal ? aCx - (n.x + n.width / 2) : aCy - (n.y + n.height / 2);
    const dperp = horizontal ? aCy - (n.y + n.height / 2) : aCx - (n.x + n.width / 2);
    return dp * (horizontal ? dir.x : dir.y) > 0 && Math.abs(dperp) <= Math.abs(dp);
  });
  if (fan.length) {
    return fan.reduce((best, n) => {
      const bCx = best.x + best.width / 2;
      const bCy = best.y + best.height / 2;
      const dN = Math.hypot(n.x + n.width / 2 - aCx, n.y + n.height / 2 - aCy);
      const dB = Math.hypot(bCx - aCx, bCy - aCy);
      return dN < dB ? n : best;
    });
  }
  return null;
}

/** 键盘持续移动的手势态（不进 React，与拖拽/平移同一策略）。 */
interface MoveState {
  dirs: Set<string>;
  vx: number;
  vy: number;
  raf: number;
  positions: Record<string, { x: number; y: number }> | null;
}

export function useCanvasKeyboard(refs: CanvasKeyboardRefs, handlers: CanvasKeyboardHandlers): void {
  const { nodesRef, layoutRef, selectionRef, selectedRef } = refs;
  const { schedule, commit, isLocked, onSelect, setSelection, renameAt } = handlers;

  /** 稳定引用：监听器只挂一次，每次触发读 ref 的最新值。 */
  const handlersRef = useRef({ schedule, commit, isLocked, onSelect, setSelection, renameAt });
  handlersRef.current = { schedule, commit, isLocked, onSelect, setSelection, renameAt };
  const stateRef = useRef({ nodesRef, layoutRef, selectionRef, selectedRef });
  stateRef.current = { nodesRef, layoutRef, selectionRef, selectedRef };

  const moveRef = useRef<MoveState>({ dirs: new Set(), vx: 0, vy: 0, raf: -1, positions: null });

  /** 把选中的节点按当前速度挪一格，并把位置写进 layoutRef（与节点拖动同构）。 */
  const stepMove = useCallback(() => {
    const move = moveRef.current;
    const { nodesRef: nR, layoutRef: lR, selectionRef: sR } = stateRef.current;
    const sel = sR.current;
    if (!sel.nodes.length) return false;
    if (!move.positions) move.positions = { ...lR.current.positions };
    const positions = move.positions;
    const moved = move.vx !== 0 || move.vy !== 0;
    if (!moved) return true;
    // #92 同款纪律：热路径查节点走一次 O(n) 建的索引，别每个 key 一次 O(n) find。
    const byKey = new Map(nR.current.map((n) => [n.key, n] as const));
    for (const key of sel.nodes) {
      const n = byKey.get(key);
      if (!n) continue;
      n.x += move.vx;
      n.y += move.vy;
      positions[key] = { x: n.x, y: n.y };
    }
    stateRef.current.layoutRef.current = { ...lR.current, positions };
    handlersRef.current.schedule();
    return true;
  }, []);

  /** 持续移动主循环：按住加速，松开衰减，停稳后一次 commit（NX-PG 的加速/衰减手感）。 */
  const moveLoop = useCallback(() => {
    const move = moveRef.current;
    let ax = 0;
    let ay = 0;
    for (const key of move.dirs) {
      ax += DIRECTIONS[key].x;
      ay += DIRECTIONS[key].y;
    }
    if (ax !== 0 || ay !== 0) {
      move.vx = Math.max(-MOVE_MAX, Math.min(MOVE_MAX, move.vx + ax * MOVE_ACCEL));
      move.vy = Math.max(-MOVE_MAX, Math.min(MOVE_MAX, move.vy + ay * MOVE_ACCEL));
    } else {
      move.vx *= MOVE_DECAY;
      move.vy *= MOVE_DECAY;
      if (Math.abs(move.vx) < MOVE_STOP_EPS && Math.abs(move.vy) < MOVE_STOP_EPS) {
        move.vx = 0;
        move.vy = 0;
      }
    }
    if (move.vx === 0 && move.vy === 0 && move.dirs.size === 0) {
      move.raf = -1;
      move.positions = null;
      handlersRef.current.commit();
      return;
    }
    stepMove();
    move.raf = requestAnimationFrame(moveLoop);
  }, [stepMove]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (inEditable(e.target)) return;
      if (handlersRef.current.isLocked()) return;
      const { selectionRef: sR, nodesRef: nR, selectedRef: selR } = stateRef.current;
      const dir = DIRECTIONS[e.key];
      const mod = e.ctrlKey || e.metaKey;

      // —— C-a：全选（NX-PG selectAll 含边）——
      if (mod && !e.altKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        const all = { nodes: nR.current.map((n) => n.key), links: stateRef.current.layoutRef.current.links.map((l) => l.id) };
        const primary = all.nodes.includes(selR.current) ? selR.current : (all.nodes[0] ?? '');
        handlersRef.current.setSelection(all, primary);
        return;
      }

      // —— 方向键族 ——
      if (dir) {
        // C-A-arrow = 跳跃移动 ±100（NX-PG jumpMove*）
        if (mod && e.altKey) {
          if (!sR.current.nodes.length) return;
          e.preventDefault();
          for (const key of sR.current.nodes) {
            const n = nR.current.find((x) => x.key === key);
            if (!n) continue;
            n.x += dir.x * JUMP_MOVE_PX;
            n.y += dir.y * JUMP_MOVE_PX;
            stateRef.current.layoutRef.current = {
              ...stateRef.current.layoutRef.current,
              positions: { ...stateRef.current.layoutRef.current.positions, [key]: { x: n.x, y: n.y } },
            };
          }
          handlersRef.current.schedule();
          handlersRef.current.commit();
          return;
        }
        // Alt+arrow 不归这里：useCanvasCreate 的「朝方向建块」。
        if (e.altKey) return;
        // C-arrow = 持续移动（NX-PG isContinuous：按住加速，松开衰减）
        if (mod) {
          if (!sR.current.nodes.length) return;
          e.preventDefault();
          const move = moveRef.current;
          move.dirs.add(e.key);
          if (move.raf === -1) {
            move.raf = requestAnimationFrame(moveLoop);
          }
          return;
        }
        // arrow / S-arrow = 方向导航选中（NX-PG selectChangeEngine）
        e.preventDefault();
        const anchorKey = sR.current.nodes[sR.current.nodes.length - 1] || selR.current;
        const anchor = nR.current.find((n) => n.key === anchorKey);
        if (!anchor) return;
        const next = pickNeighbor(nR.current, anchor, dir);
        if (!next) return;
        if (e.shiftKey) {
          // S-arrow：保留现有选中，追加邻居（NX-PG selectAdditional*）
          const cur = sR.current;
          if (!cur.nodes.includes(next.key)) {
            handlersRef.current.setSelection(
              { nodes: [...cur.nodes, next.key], links: cur.links },
              next.key,
            );
          } else {
            handlersRef.current.onSelect(next.key);
          }
        } else {
          handlersRef.current.setSelection({ nodes: [next.key], links: [] }, next.key);
        }
        return;
      }

      // —— C-enter：进编辑（NX-PG editEntityDetails；nx-sk 对应物 = 就地改名）——
      if (mod && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        const target = sR.current.nodes[sR.current.nodes.length - 1] || selR.current;
        if (target) handlersRef.current.renameAt(target);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const move = moveRef.current;
      if (DIRECTIONS[e.key] && move.dirs.has(e.key)) {
        move.dirs.delete(e.key);
        if (move.raf === -1) move.raf = requestAnimationFrame(moveLoop);
      }
    };

    // 失焦时把按住的键收干净（不然切窗口回来节点自己跑）。
    const onBlur = () => {
      moveRef.current.dirs.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      if (moveRef.current.raf !== -1) cancelAnimationFrame(moveRef.current.raf);
      moveRef.current.raf = -1;
      moveRef.current.dirs.clear();
    };
  }, [moveLoop]);
}
