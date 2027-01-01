// 任务 #90：画布的指针手势状态机（照 NX-PG 的 Controller 家族）。
//
// NX-PG 的手势分工（逐个读过 ControllerCutting / ControllerContextMenu /
// ControllerCamera / ControllerRectangleSelect / ControllerEntityClickSelectAndMove /
// ControllerNodeConnection 之后抄下来的）：
//   · 右键在**空白**处按下 → 画切线；松手 → 切掉被穿过的对象（NX-PG 没有二次确认）
//   · 右键在**节点**上按下 → 拉连线（不是切线）
//   · 右键按下到松开的位移 < 5px → 出右键菜单（既不切线也不连线）
//   · 左键在空白处拖 → 框选（向右拖 = 碰到就算，向左拖 = 完全装下才算）
//   · 空格 + 左键拖 / 中键拖 → 平移摄像机
//   · 左键点节点 → 选中（Ctrl 加选、Ctrl+Shift 反选、Shift 加选）；拖 → 移动
//     （按住 Shift 拖 = 锁单轴：位移大的那根轴留着，另一根冻住）
//   · Delete / Backspace → 删掉当前选中的节点与连线
//
// 这里只管「手势怎么判」；画出来的事在 canvasRender.ts，纯算术在 shared/canvasGestures.ts。
import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import type { CanvasLayout } from '../../../../shared/model.ts';
import type { CanvasNode } from '../../../../shared/canvasLayout.ts';
import {
  AXIS_LOCK_THRESHOLD, CLICK_THRESHOLD_PX, rectBetween, segmentHitsRect, segmentsIntersect,
  type Point,
} from '../../../../shared/canvasGestures.ts';
import {
  borderPoint, CUT_FLASH_FRAMES, hitNode, nodeIndex, RECT_FADE_FRAMES, viewToWorld,
  type CameraState, type CutFlash, type CutState, type DragState, type RectFade, type RectState,
} from './canvasRender.ts';
import {
  applyClickSelection as applyClick, mergeSelection, pickByRect, rectSelectionOf,
  type CanvasSelection,
} from './canvasSelection.ts';

export type { CanvasSelection };

/** 探针属性要同步哪一部分：all = 三块全写；gesture = 切线 + 框选；selection = 选中集合。 */
export type ProbeKind = 'all' | 'gesture' | 'selection';

/** 右键菜单要开在哪、对着什么。 */
export interface ContextMenuRequest {
  /** 视口坐标（client）。 */
  clientX: number;
  clientY: number;
  target:
    | { kind: 'node'; key: string }
    | { kind: 'link'; id: string }
    | { kind: 'blank'; world: Point };
}

export interface CanvasPointerRefs {
  nodesRef: MutableRefObject<CanvasNode[]>;
  layoutRef: MutableRefObject<CanvasLayout>;
  camRef: MutableRefObject<CameraState>;
  sizeRef: MutableRefObject<{ w: number; h: number }>;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  modeRef: MutableRefObject<'select' | 'link'>;
  dragRef: MutableRefObject<DragState | null>;
  cutRef: MutableRefObject<CutState | null>;
  rectRef: MutableRefObject<RectState | null>;
  pointerRef: MutableRefObject<Point>;
  /** 悬停的节点 key（画布高亮用）。 */
  hoverRef: MutableRefObject<string>;
  selectionRef: MutableRefObject<CanvasSelection>;
  /** 切线余晖 / 框选淡出（任务 #90）。 */
  cutFlashesRef: MutableRefObject<CutFlash[]>;
  rectFadesRef: MutableRefObject<RectFade[]>;
  /** 空格键是否按着（NX-PG 的 pressingKeySet）。 */
  spaceRef: MutableRefObject<boolean>;
}

export interface CanvasPointerHandlers {
  onSelect: (key: string) => void;
  onAddLink: (from: string, to: string) => void;
  onRemoveLink: (id: string) => void;
  /** 任务 #90：删节点（走既有 DELETE /api/entries/:ref/blocks/:key 链路）。 */
  onDeleteNodes: (keys: string[]) => void;
  pickLink: (wx: number, wy: number) => string;
  schedule: () => void;
  /** 相机锁着（就地改名中 / 右键菜单开着）。 */
  isLocked: () => boolean;
  onContextMenu: (req: ContextMenuRequest) => void;
  /** 手势结束：把摄像机 / 位置写回（节流落盘走既有那条路）。kind='camera' 表示只动了摄像机。 */
  commit: (kind?: 'all' | 'camera') => void;
  /** 左键连线手势结束：退出连线模式（工具条按钮高亮跟着回「选择」）。 */
  exitLinkMode: () => void;
}

export interface CanvasPointerApi {
  onPointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLCanvasElement>) => void;
  /** 指针被系统打断（取消）：收尾，不执行删除。 */
  onPointerCancel: () => void;
  /** 清空选中（Delete 之后 / 点空白之后）。 */
  clearSelection: () => void;
  /**
   * 任务 #93：改选中集合给**别的输入源**用（键盘全选 / 方向导航）。
   * primary 是要同步给块视图高亮的 key（undefined = 不改）。
   */
  setSelection: (next: CanvasSelection, primary?: string) => void;
  /** 手动同步交互态探针属性（挂载初值用；此后手势内部自己同步）。 */
  syncProbe: (kind?: ProbeKind) => void;
}

export function useCanvasPointer(refs: CanvasPointerRefs, handlers: CanvasPointerHandlers): CanvasPointerApi {
  const {
    nodesRef, layoutRef, camRef, sizeRef, canvasRef, modeRef, dragRef, cutRef, rectRef,
    pointerRef, hoverRef, selectionRef, cutFlashesRef, rectFadesRef, spaceRef,
  } = refs;
  const {
    onSelect, onAddLink, onRemoveLink, onDeleteNodes,
    pickLink, schedule, isLocked, onContextMenu, commit, exitLinkMode,
  } = handlers;

  /** 本地坐标（相对画布左上角）。 */
  const localPoint = useCallback((e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left || 0), y: e.clientY - (r?.top || 0) };
  }, [canvasRef]);

  /** 视野坐标 → 世界坐标。 */
  const toWorld = useCallback((p: Point): Point => (
    viewToWorld(camRef.current, sizeRef.current.w, sizeRef.current.h, p.x, p.y)
  ), [camRef, sizeRef]);

  /**
   * DOM 探针（任务 #90 新增的独立属性，不动既有 data-canvas-nodes/camera/links 的格式）：
   *   data-canvas-selection   = JSON {nodes:[key],links:[id]}
   *   data-canvas-cut         = JSON {active,x1,y1,x2,y2,nodes:[key],links:[id]}（世界坐标）
   *   data-canvas-select-rect = JSON {x,y,w,h}（世界坐标）或 null
   * 这些是逐帧变的状态，走 setAttribute 而不是 React state（不进重渲染）。
   *
   * 任务 #92：拆成三段并按「上次写过的字符串」缓存——切线/框选拖动的每次 move 只变
   * gesture 两块，selection 原样跳过（不再每次 move 都白白 stringify 三份）。
   * 字符串没变就不写 DOM（减少属性变更引发的观察者/样式检查成本）。
   */
  const probeCache = useRef({ sel: '', cut: '', rect: '' });
  const syncProbe = useCallback((kind: ProbeKind = 'all') => {
    const el = canvasRef.current;
    if (!el) return;
    if (kind !== 'gesture') {
      const sel = JSON.stringify(selectionRef.current);
      if (probeCache.current.sel !== sel) {
        probeCache.current.sel = sel;
        el.setAttribute('data-canvas-selection', sel);
      }
    }
    if (kind !== 'selection') {
      const cut = cutRef.current;
      const cutJson = JSON.stringify(cut
        ? {
          active: true,
          x1: cut.startX, y1: cut.startY, x2: cut.curX, y2: cut.curY,
          nodes: cut.nodeKeys, links: cut.linkIds,
        }
        : { active: false, nodes: [], links: [] });
      if (probeCache.current.cut !== cutJson) {
        probeCache.current.cut = cutJson;
        el.setAttribute('data-canvas-cut', cutJson);
      }
      const rect = rectRef.current;
      const rectJson = JSON.stringify(rect
        ? (() => {
          const r = rectBetween({ x: rect.startX, y: rect.startY }, { x: rect.curX, y: rect.curY });
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        })()
        : null);
      if (probeCache.current.rect !== rectJson) {
        probeCache.current.rect = rectJson;
        el.setAttribute('data-canvas-select-rect', rectJson);
      }
    }
  }, [canvasRef, cutRef, rectRef, selectionRef]);

  /** 改选中集合（并同步给块视图）。 */
  const setSelection = useCallback((next: CanvasSelection, primary?: string) => {
    selectionRef.current = next;
    syncProbe('selection');
    if (primary !== undefined) onSelect(primary);
    schedule();
  }, [onSelect, schedule, selectionRef, syncProbe]);

  const clearSelection = useCallback(() => {
    setSelection({ nodes: [], links: [] });
  }, [setSelection]);

  // —— 余晖 / 淡出的帧推进（跟 #89 的创建闪光同一套路：自终止的 RAF）——
  const fxRafRef = useRef(-1);
  const fxLoopRef = useRef<() => void>(() => {});
  fxLoopRef.current = () => {
    if (fxRafRef.current !== -1) return;
    fxRafRef.current = requestAnimationFrame(() => {
      fxRafRef.current = -1;
      let alive = false;
      for (const f of cutFlashesRef.current) {
        f.t += 1;
        if (f.t < CUT_FLASH_FRAMES) alive = true;
      }
      cutFlashesRef.current = cutFlashesRef.current.filter((f) => f.t < CUT_FLASH_FRAMES);
      for (const f of rectFadesRef.current) {
        f.t += 1;
        if (f.t < RECT_FADE_FRAMES) alive = true;
      }
      rectFadesRef.current = rectFadesRef.current.filter((f) => f.t < RECT_FADE_FRAMES);
      schedule();
      if (alive) fxLoopRef.current();
    });
  };

  // —— 切线：算被穿过的节点与连线 ——
  const updateCut = useCallback((cut: CutState) => {
    const nodeKeys: string[] = [];
    for (const n of nodesRef.current) {
      if (segmentHitsRect(cut.startX, cut.startY, cut.curX, cut.curY,
        { x: n.x, y: n.y, width: n.width, height: n.height })) nodeKeys.push(n.key);
    }
    // 任务 #92：按数组身份缓存的索引（此前每次 move 都重建整个 Map）。
    const byKey = nodeIndex(nodesRef.current);
    const linkIds: string[] = [];
    for (const l of layoutRef.current.links) {
      const a = byKey.get(l.from);
      const b = byKey.get(l.to);
      if (!a || !b) continue;
      const s = borderPoint(a, b);
      const t = borderPoint(b, a);
      if (segmentsIntersect(cut.startX, cut.startY, cut.curX, cut.curY, s.x, s.y, t.x, t.y)) linkIds.push(l.id);
    }
    cut.nodeKeys = nodeKeys;
    cut.linkIds = linkIds;
  }, [layoutRef, nodesRef]);

  /** 松手：切掉被穿过的对象（先连线后节点，NX-PG 的删除顺序）。 */
  const finishCut = useCallback((cut: CutState) => {
    const dist = Math.hypot(cut.curX - cut.startX, cut.curY - cut.startY);
    // 余晖（NX-PG 的 LineCuttingEffect）：宽度 = 距离 / 10，15 帧走完。
    cutFlashesRef.current = [...cutFlashesRef.current, {
      x1: cut.startX, y1: cut.startY, x2: cut.curX, y2: cut.curY, width: dist / 10, t: 0,
    }];
    fxLoopRef.current();
    if (cut.linkIds.length) for (const id of cut.linkIds) onRemoveLink(id);
    if (cut.nodeKeys.length) onDeleteNodes(cut.nodeKeys);
  }, [cutFlashesRef, onDeleteNodes, onRemoveLink]);

  // —— 选中：点节点 / 点连线 ——
  const applyClickSelection = useCallback((key: string, e: ReactPointerEvent<HTMLCanvasElement>) => {
    const next = applyClick(selectionRef.current, key, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    setSelection(next, key);
  }, [selectionRef, setSelection]);

  // —— 框选：按方向决定「碰到就算」还是「完全装下才算」——
  const applyRectSelection = useCallback((rect: RectState, e: ReactPointerEvent<HTMLCanvasElement>) => {
    const { box, mode } = rectSelectionOf(rect.startX, rect.startY, rect.curX, rect.curY);
    const hit = pickByRect(nodesRef.current, layoutRef.current.links, box, mode);
    const next = mergeSelection(selectionRef.current, hit, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    setSelection(next, hit.nodes[0] ?? '');
  }, [layoutRef, nodesRef, selectionRef, setSelection]);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    // 相机锁着（就地改名中 / 右键菜单开着）：这一轮手势不启动。
    if (isLocked()) return;
    const p = localPoint(e);
    const world = toWorld(p);
    const hit = hitNode(nodesRef.current, world.x, world.y);
    const linkId = pickLink(world.x, world.y);
    const button = e.button;

    // 中键拖 = 平移摄像机（NX-PG ControllerCamera：button === 1 → move camera）。
    if (button === 1) {
      dragRef.current = {
        mode: 'pan', startX: p.x, startY: p.y, button,
        camX: camRef.current.x, camY: camRef.current.y, moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // 右键：节点上 = 拉连线；空白处 = 切线；连线上 = 什么都不做（等右键菜单）。
    if (button === 2) {
      if (hit) {
        dragRef.current = { mode: 'link', startX: p.x, startY: p.y, from: hit.key, moved: false, button };
        e.currentTarget.setPointerCapture(e.pointerId);
        schedule();
        return;
      }
      if (!linkId) {
        cutRef.current = {
          startX: world.x, startY: world.y, curX: world.x, curY: world.y, nodeKeys: [], linkIds: [],
        };
        updateCut(cutRef.current);
        dragRef.current = { mode: 'cut', startX: p.x, startY: p.y, moved: false, button };
        e.currentTarget.setPointerCapture(e.pointerId);
        syncProbe('gesture');
        schedule();
      }
      return;
    }

    // 空格 + 左键拖 = 平移摄像机（NX-PG 的 enableSpaceKeyMouseLeftDrag）。
    if (spaceRef.current) {
      dragRef.current = {
        mode: 'pan', startX: p.x, startY: p.y, button,
        camX: camRef.current.x, camY: camRef.current.y, moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // 连线模式（= NX-PG 的 connectAndCut）：节点上拖 = 连线；空白处拖 = 切线。
    if (modeRef.current === 'link') {
      if (hit) {
        dragRef.current = { mode: 'link', startX: p.x, startY: p.y, from: hit.key, moved: false, button };
        e.currentTarget.setPointerCapture(e.pointerId);
        schedule();
        return;
      }
      if (!linkId) {
        cutRef.current = {
          startX: world.x, startY: world.y, curX: world.x, curY: world.y, nodeKeys: [], linkIds: [],
        };
        updateCut(cutRef.current);
        dragRef.current = { mode: 'cut', startX: p.x, startY: p.y, moved: false, button };
        e.currentTarget.setPointerCapture(e.pointerId);
        syncProbe('gesture');
        schedule();
      }
      return;
    }

    // 选择模式：点节点 = 选中（带修饰键），随后拖 = 移动。
    if (hit) {
      applyClickSelection(hit.key, e);
      const moveKeys = selectionRef.current.nodes.includes(hit.key)
        ? [...selectionRef.current.nodes]
        : [hit.key];
      const moveOrigins: Record<string, { x: number; y: number }> = {};
      // 任务 #92：起点解析走缓存索引（此前每个 key 一次 O(n) find）。
      const byKey = nodeIndex(nodesRef.current);
      for (const key of moveKeys) {
        const n = byKey.get(key);
        if (n) moveOrigins[key] = { x: n.x, y: n.y };
      }
      dragRef.current = {
        mode: 'node', startX: p.x, startY: p.y, key: hit.key, moved: false, button,
        originX: hit.x, originY: hit.y, axisLock: '', accX: 0, accY: 0,
        moveKeys, moveOrigins,
        // 任务 #92：positions 本手势只拷一份；拖动中原地更新（不再每事件整份拷贝）。
        positions: { ...layoutRef.current.positions },
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      schedule();
      return;
    }

    // 点连线 = 选中这条线（删除走既有 onRemoveLink 链路）。
    if (linkId) {
      const cur = selectionRef.current;
      const ctrl = e.ctrlKey || e.metaKey;
      const links = ctrl
        ? (cur.links.includes(linkId) ? cur.links.filter((x) => x !== linkId) : [...cur.links, linkId])
        : [linkId];
      setSelection({ nodes: ctrl ? cur.nodes : [], links });
      return;
    }

    // 空白处拖 = 框选（NX-PG ControllerRectangleSelect）。
    rectRef.current = { startX: world.x, startY: world.y, curX: world.x, curY: world.y };
    dragRef.current = { mode: 'rect', startX: p.x, startY: p.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    syncProbe('gesture');
    schedule();
  }, [applyClickSelection, camRef, cutRef, dragRef, isLocked, localPoint, modeRef, nodesRef, pickLink, rectRef, schedule, selectionRef, spaceRef, syncProbe, toWorld, updateCut]);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = localPoint(e);
    const world = toWorld(p);
    pointerRef.current = world;
    const drag = dragRef.current;
    if (!drag) {
      // 没有手势时只更新悬停高亮（改到别的节点才重画）。
      const next = hitNode(nodesRef.current, world.x, world.y)?.key || '';
      if (hoverRef.current !== next) {
        hoverRef.current = next;
        schedule();
      }
      return;
    }
    const dx = p.x - drag.startX;
    const dy = p.y - drag.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    const scale = camRef.current.scale;

    if (drag.mode === 'node') {
      let wdx = dx / scale;
      let wdy = dy / scale;
      // Shift 单轴锁（NX-PG ControllerEntityClickSelectAndMove 的 shiftAxisLock）：
      // 位移超过 3（世界单位）后，锁住位移大的那根轴，另一根冻住。
      if (e.shiftKey) {
        drag.accX = (drag.accX || 0) + wdx;
        drag.accY = (drag.accY || 0) + wdy;
        if (!drag.axisLock) {
          const ax = Math.abs(drag.accX);
          const ay = Math.abs(drag.accY);
          if (ax > AXIS_LOCK_THRESHOLD || ay > AXIS_LOCK_THRESHOLD) drag.axisLock = ax >= ay ? 'x' : 'y';
        }
        if (drag.axisLock === 'x') wdy = 0;
        else if (drag.axisLock === 'y') wdx = 0;
      }
      const keys = drag.moveKeys?.length ? drag.moveKeys : (drag.key ? [drag.key] : []);
      const origins = drag.moveOrigins || {};
      // 任务 #92：positions 在手势开始时拷过一份（drag.positions），拖动中**原地**更新。
      // 后台 reload 会把 layoutRef 整个换掉——positions 身份对不上时才重新取一份（罕见路径）；
      // 正常路径这里只剩一次身份比较，不再每个 pointermove 都 `{...positions}` 整份拷贝。
      if (drag.positions === undefined || layoutRef.current.positions !== drag.positions) {
        drag.positions = { ...layoutRef.current.positions };
      }
      const positions = drag.positions;
      // key → 节点走缓存索引：数组身份没变就是 O(1)（此前每个 key 一次 O(n) find，多选拖动 O(n²)）。
      const byKey = nodeIndex(nodesRef.current);
      for (const key of keys) {
        const origin = origins[key];
        if (!origin) continue;
        const n = byKey.get(key);
        if (!n) continue;
        n.x = Math.round(origin.x + wdx);
        n.y = Math.round(origin.y + wdy);
        positions[key] = { x: n.x, y: n.y };
      }
      // positions 是原地更新的同一份对象：layoutRef 只需浅替换一次（O(1)），
      // commit / 切线 / 命中读到的一直是最新值。
      layoutRef.current = { ...layoutRef.current, positions };
      schedule();
      return;
    }

    if (drag.mode === 'pan' && drag.camX !== undefined && drag.camY !== undefined) {
      camRef.current = {
        ...camRef.current,
        x: drag.camX - dx / scale,
        y: drag.camY - dy / scale,
      };
      schedule();
      return;
    }

    if (drag.mode === 'cut' && cutRef.current) {
      cutRef.current.curX = world.x;
      cutRef.current.curY = world.y;
      updateCut(cutRef.current);
      syncProbe('gesture');
      schedule();
      return;
    }

    if (drag.mode === 'rect' && rectRef.current) {
      rectRef.current.curX = world.x;
      rectRef.current.curY = world.y;
      syncProbe('gesture');
      schedule();
      return;
    }

    if (drag.mode === 'link') schedule();
  }, [camRef, cutRef, dragRef, hoverRef, layoutRef, localPoint, nodesRef, rectRef, schedule, syncProbe, toWorld, updateCut]);

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const p = localPoint(e);

    // 右键：位移小于 5px 算「点」→ 出菜单；否则算「拖」→ 切线 / 连线。
    if (drag.button === 2) {
      const dist = Math.hypot(p.x - drag.startX, p.y - drag.startY);
      if (dist < CLICK_THRESHOLD_PX) {
        const world = toWorld(p);
        const hit = hitNode(nodesRef.current, world.x, world.y);
        const linkId = pickLink(world.x, world.y);
        onContextMenu({
          clientX: e.clientX,
          clientY: e.clientY,
          target: hit
            ? { kind: 'node', key: hit.key }
            : (linkId ? { kind: 'link', id: linkId } : { kind: 'blank', world: { x: world.x, y: world.y } }),
        });
        return;
      }
      if (drag.mode === 'cut' && cutRef.current) {
        const cut = cutRef.current;
        cutRef.current = null;
        syncProbe('gesture');
        finishCut(cut);
        schedule();
        return;
      }
      if (drag.mode === 'link' && drag.from && drag.moved) {
        const hit = hitNode(nodesRef.current, pointerRef.current.x, pointerRef.current.y);
        if (hit && hit.key !== drag.from) onAddLink(drag.from, hit.key);
        // #87 的老行为：连完线退回选择模式（工具条按钮高亮跟着回）。
        exitLinkMode();
        schedule();
        return;
      }
      return;
    }

    if (drag.mode === 'rect' && rectRef.current) {
      const rect = rectRef.current;
      rectRef.current = null;
      syncProbe('gesture');
      if (!drag.moved) {
        // 点空白 = 取消选中（NX-PG：点空白清选择）。
        clearSelection();
      } else {
        applyRectSelection(rect, e);
        const { box, mode } = rectSelectionOf(rect.startX, rect.startY, rect.curX, rect.curY);
        // 框选矩形的淡出（NX-PG 的 RectangleFadeEffect，20 帧）。
        rectFadesRef.current = [...rectFadesRef.current, {
          x: box.x, y: box.y, width: box.width, height: box.height, mode, t: 0,
        }];
        fxLoopRef.current();
      }
      schedule();
      return;
    }

    if (drag.mode === 'node' && drag.moved) {
      commit();
      schedule();
      return;
    }

    if (drag.mode === 'pan' && drag.moved) {
      commit('camera');
      schedule();
      return;
    }

    // 连线模式下的左键拖：落到别的节点 = 建链接，然后退回选择模式（#87 的老行为）。
    if (drag.mode === 'link' && drag.from) {
      if (drag.moved) {
        const hit = hitNode(nodesRef.current, pointerRef.current.x, pointerRef.current.y);
        if (hit && hit.key !== drag.from) onAddLink(drag.from, hit.key);
      }
      exitLinkMode();
      schedule();
    }
  }, [applyRectSelection, clearSelection, commit, cutRef, dragRef, exitLinkMode, finishCut, localPoint, nodesRef, onAddLink, onContextMenu, pickLink, pointerRef, rectFadesRef, rectRef, schedule, syncProbe, toWorld]);

  /** 指针被系统打断（取消）：收干净，不执行删除。 */
  const onPointerCancel = useCallback(() => {
    dragRef.current = null;
    cutRef.current = null;
    rectRef.current = null;
    syncProbe('gesture');
    schedule();
  }, [cutRef, dragRef, rectRef, schedule, syncProbe]);

  // —— 键盘：Delete / Backspace 删选中；c 切左键模式（NX-PG 的 LeftButtonModeSwitch）——
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inEditable = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // 焦点在可编辑元素里（就地改名的 textarea、块视图的输入框）时**不删**。
        if (inEditable || isLocked()) return;
        const sel = selectionRef.current;
        if (!sel.nodes.length && !sel.links.length) return;
        e.preventDefault();
        if (sel.links.length) for (const id of sel.links) onRemoveLink(id);
        if (sel.nodes.length) onDeleteNodes(sel.nodes);
        clearSelection();
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection, isLocked, onDeleteNodes, onRemoveLink, selectionRef]);

  // —— 空格键：按住就是「平移模式」（NX-PG 的 pressingKeySet）——
  useEffect(() => {
    const isSpace = (e: KeyboardEvent) => e.key === ' ' || e.code === 'Space';
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isSpace(e)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      spaceRef.current = true;
      // 别让空格把页面滚走（画布上是平移手势，不是翻页）。
      if (t === document.body || t === document.documentElement) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!isSpace(e)) return;
      spaceRef.current = false;
    };
    const onBlur = () => { spaceRef.current = false; };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [spaceRef]);

  // 卸载时收干净：特效的 RAF 不能留下。
  useEffect(() => () => {
    if (fxRafRef.current !== -1) {
      cancelAnimationFrame(fxRafRef.current);
      fxRafRef.current = -1;
    }
    cutFlashesRef.current = [];
    rectFadesRef.current = [];
  }, [cutFlashesRef, rectFadesRef]);

  return {
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
    clearSelection, setSelection, syncProbe,
  };
}
