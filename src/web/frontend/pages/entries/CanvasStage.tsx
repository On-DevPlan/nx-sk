// 任务 #87：画布视图的轻量 Canvas 2D 舞台（参照 NX-PG 的 Camera / Renderer / Controller 分层）。
// 任务 #90：手势与 NX-PG 完全对齐（切线删除 / 右键菜单 / 框选 / 多选 / 单轴锁 / 相机手势）。
//
// 借鉴 NX-PG 的流畅性策略（逐条落到实现）：
//   1. 单一 requestAnimationFrame 主循环 + 脏标记（dirty）：静止时 0 次重绘，交互中每帧一次；
//   2. 世界坐标 → 视野坐标的 camera 变换（x/y/scale），拖拽/平移/缩放只改 camera 或节点坐标，
//      不触发 React render，不重排 DOM；
//   3. 视锥裁剪（getCoverWorldRectangle + isOverView）：视野外节点与连线直接跳过绘制；
//   4. devicePixelRatio 缩放：高分屏清晰不模糊；
//   5. 指针事件用 setPointerCapture + 直接改模型 + schedule()，不做逐像素 setState；
//   6. 连线按节点边界求交点（对齐 NX-PG 的 ConnectPoint 语义），箭头指向目标节点。
//
// 手势分工照 NX-PG 的 Controller 家族（逐个读过源码后抄的，详见 canvasPointer.ts 头注释）：
//   右键空白拖 = 切线删除；右键点一下 = 右键菜单；右键节点拖 = 拉连线；
//   左键空白拖 = 框选；空格+左键拖 / 中键拖 = 平移；左键点节点 = 选中；Shift 拖 = 锁单轴；
//   Delete / Backspace = 删掉选中的节点与连线；c = 切左键模式（选择 / 连线）。
//
// 视觉遵循 nx-sk 现有 token（--paper / --soft / --ink / --accent / --line / --danger），不用黑底，
// 不做侧边 border 高亮。
//
// DOM 契约（给自动化探针与辅助技术用）：canvas 元素上带
//   data-canvas-nodes  = JSON [{key,x,y,w,h,label}]（世界坐标）
//   data-canvas-camera = JSON {x,y,scale}
//   data-canvas-links  = JSON [{id,from,to,x1,y1,x2,y2}]（世界坐标端点）
// 任务 #90 新增三个**独立**属性（不动上面三个的格式）：
//   data-canvas-selection   = JSON {nodes:[key],links:[id]}
//   data-canvas-cut         = JSON {active,x1,y1,x2,y2,nodes:[key],links:[id]}（世界坐标）
//   data-canvas-select-rect = JSON {x,y,w,h}（世界坐标）或 null
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CanvasLayout } from '../../../../shared/model.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import {
  buildCanvasNodes, clampScale, fitCamera, wheelZoomFactor, wheelZoomSteps,
  type CanvasNode,
} from '../../../../shared/canvasLayout.ts';
import { rectBetween } from '../../../../shared/canvasGestures.ts';
import { displayTitle } from '../../components/blockShell/BlockShell.tsx';
import {
  borderPoint, distanceToSegment, drawFrame, hitNode, LINK_PICK_PX, viewToWorld,
  type CameraState, type CutFlash, type CutState, type DragState, type FlashEffect, type RectFade, type RectState,
} from './canvasRender.ts';
import { useCanvasCreate } from './useCanvasCreate.ts';
import { useCanvasPointer, type CanvasSelection, type ContextMenuRequest } from './canvasPointer.ts';
import CanvasContextMenu, { type CanvasMenuItem } from './canvasContextMenu.tsx';

export interface CanvasStageProps {
  structure: BlockView[];
  layout: CanvasLayout;
  /** 当前选中的块 key（画布与块视图双向定位）。 */
  selectedKey: string;
  /** 拖拽/连线/摄像机持久化的节流写回（本地即时更新，服务端延迟落盘）。 */
  onCommitLayout: (layout: CanvasLayout) => void;
  /** 选中块（同步到块视图的 data-block）。 */
  onSelect: (key: string) => void;
  /** 双击节点：跳到块视图并定位该块。 */
  onOpenBlock: (key: string) => void;
  /** 新增一条链接。 */
  onAddLink: (from: string, to: string) => void;
  /** 删除一条链接。 */
  onRemoveLink: (id: string) => void;
  /**
   * 任务 #89：在画布上新建一个块。
   * 位置是世界坐标的**左上角**（调用方已经算好：双击 = 以点击点为中心；
   * 方向键 = 照 NX-PG 的对齐规则）。返回新块的 key（服务端生成）。
   */
  onCreateNode: (pos: { x: number; y: number }) => Promise<string | undefined>;
  /** 任务 #89：就地改名提交——把标题写回块（画布节点与块标题同源，#87 的一一对应不破）。 */
  onRenameNode: (key: string, name: string) => void;
  /**
   * 任务 #90：删节点（切线删除 / 右键菜单 / Delete 键都走这一条）。
   * 内部走既有 `DELETE /api/entries/:ref/blocks/:key` 链路，不新写删除接口。
   */
  onDeleteNodes: (keys: string[]) => void;
  /**
   * 任务 #88：工具条右侧的额外槽位（画布态下的「呈现方式」分段控件）。
   * 画布态右栏是收起来的——切走画布的入口必须在这里，不能只留一条死路。
   */
  toolbarExtra?: ReactNode;
}

export default function CanvasStage({
  structure, layout, selectedKey, onCommitLayout, onSelect, onOpenBlock, onAddLink, onRemoveLink,
  onCreateNode, onRenameNode, onDeleteNodes, toolbarExtra,
}: CanvasStageProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<'select' | 'link'>('select');
  const [zoom, setZoom] = useState(() => Math.round((layout.camera?.scale || 1) * 100));
  /**
   * 摄像机的「已定位置」：只在一帧一帧的拖拽**结束**或缩放落定后写回 state。
   * 拖拽过程里摄像机只在 ref 里变（不进 React，不触发重渲染），
   * 这样 DOM 契约里的 data-canvas-camera 始终是「落定后的真实位置」。
   */
  const [cameraView, setCameraView] = useState<CameraState>(() => ({
    x: layout.camera?.x || 0, y: layout.camera?.y || 0, scale: clampScale(layout.camera?.scale || 1),
  }));

  // 所有交互态放 ref，逐帧只读 ref：杜绝拖拽时 React 重渲染（NX-PG 的核心流畅策略）。
  const nodesRef = useRef<CanvasNode[]>([]);
  const layoutRef = useRef<CanvasLayout>(layout);
  const camRef = useRef<CameraState>({
    x: layout.camera?.x || 0, y: layout.camera?.y || 0, scale: layout.camera?.scale || 1,
  });
  const selectedRef = useRef(selectedKey);
  const hoverRef = useRef('');
  const dragRef = useRef<DragState | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: -9999, y: -9999 });
  const modeRef = useRef(mode);
  const sizeRef = useRef({ w: 0, h: 0 });
  const dirtyRef = useRef(true);
  const rafRef = useRef(-1);
  /** 摄像机是否已经定过位（决定首次进入要不要 fit）。 */
  const camInitRef = useRef(false);
  /** 摄像机落盘节流定时器（见 commit）。 */
  const camCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * 任务 #89：正在就地改名的节点 key（画布上不画它的标题，避免与浮层叠字）
   * 与正在跑的创建闪光。两个 ref 放在这里，因为绘制热路径要直接读它们。
   */
  const editingRef = useRef('');
  const flashesRef = useRef<FlashEffect[]>([]);
  /** 任务 #90：切线 / 框选 / 多选 / 特效的交互态（逐帧变，不进 React）。 */
  const cutRef = useRef<CutState | null>(null);
  const rectRef = useRef<RectState | null>(null);
  const selectionRef = useRef<CanvasSelection>({ nodes: [], links: [] });
  const cutFlashesRef = useRef<CutFlash[]>([]);
  const rectFadesRef = useRef<RectFade[]>([]);
  const spaceRef = useRef(false);
  /** 右键菜单开着？开着就锁相机（NX-PG 的 isCameraLocked）。 */
  const menuRef = useRef<ContextMenuRequest | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: CanvasMenuItem[] } | null>(null);
  const callbacksRef = useRef({
    onCommitLayout, onSelect, onOpenBlock, onAddLink, onRemoveLink, onCreateNode, onRenameNode, onDeleteNodes,
  });
  callbacksRef.current = {
    onCommitLayout, onSelect, onOpenBlock, onAddLink, onRemoveLink, onCreateNode, onRenameNode, onDeleteNodes,
  };

  // 块 → 画布节点的输入（与块视图共用同一份 structure，key 与标题同源）。
  const blocks = useMemo(() => structure.map((n) => ({
    key: n.key,
    label: displayTitle(n) || n.label || n.key,
    kind: n.kind,
    type: n.type,
    depth: n.depth,
  })), [structure]);

  // 节点表：已保存坐标优先，其余自动排版。拖拽时直接改这些对象（不进 React state）。
  const nodes = useMemo(() => buildCanvasNodes(blocks, layout), [blocks, layout]);

  // 连线的世界坐标端点（节点边界求交点），既用于绘制也用于「点线删除」的命中。
  const linkSegments = useMemo(() => {
    const byKey = new Map(nodes.map((n) => [n.key, n]));
    return layout.links.flatMap((l) => {
      const a = byKey.get(l.from);
      const b = byKey.get(l.to);
      if (!a || !b) return [];
      const s = borderPoint(a, b);
      const t = borderPoint(b, a);
      return [{ id: l.id, from: l.from, to: l.to, x1: s.x, y1: s.y, x2: t.x, y2: t.y }];
    });
  }, [nodes, layout.links]);

  // 结构或持久化布局变化时重建节点（只此一处同步 ref，不进绘制热路径）。
  useEffect(() => {
    nodesRef.current = nodes;
    layoutRef.current = layout;
    dirtyRef.current = true;
  }, [nodes, layout]);

  // 摄像机：服务端下了就用下发的；没下（第一次进这条条目）就把内容摆到视野正中。
  // 只在「还没定过位」时 fit 一次——否则新增链接这类不携带摄像机的改动会把画面拽回去。
  useEffect(() => {
    if (layout.camera) {
      camRef.current = { x: layout.camera.x, y: layout.camera.y, scale: clampScale(layout.camera.scale) };
      setZoom(Math.round(camRef.current.scale * 100));
      setCameraView(camRef.current);
    } else if (!camInitRef.current) {
      camInitRef.current = true;
      camRef.current = fitCamera(nodes);
      setZoom(Math.round(camRef.current.scale * 100));
      setCameraView(camRef.current);
    }
  }, [nodes, layout]);
  selectedRef.current = selectedKey;
  modeRef.current = mode;

  const schedule = useCallback(() => {
    dirtyRef.current = true;
    if (rafRef.current !== -1) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = -1;
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      // 整帧的绘制交给 canvasRender：这里只把「当前状态」递进去。
      drawFrame({
        ctx,
        cam: camRef.current,
        w: sizeRef.current.w,
        h: sizeRef.current.h,
        dpr: window.devicePixelRatio || 1,
        nodes: nodesRef.current,
        links: layoutRef.current.links,
        selectedKey: selectedRef.current,
        selectedKeys: selectionRef.current.nodes,
        selectedLinkIds: selectionRef.current.links,
        hoverKey: hoverRef.current,
        mode: modeRef.current,
        drag: dragRef.current,
        pointer: pointerRef.current,
        editingKey: editingRef.current,
        flashes: flashesRef.current,
        cut: cutRef.current,
        selectRect: rectRef.current,
        cutFlashes: cutFlashesRef.current,
        rectFades: rectFadesRef.current,
      });
    });
  }, []);

  /** 找离指针最近的连线（世界坐标阈值随缩放换算）。 */
  const pickLink = useCallback((wx: number, wy: number): string => {
    const threshold = LINK_PICK_PX / camRef.current.scale;
    const byKey = new Map(nodesRef.current.map((n) => [n.key, n]));
    let best = '';
    let bestD = threshold;
    for (const l of layoutRef.current.links) {
      const a = byKey.get(l.from);
      const b = byKey.get(l.to);
      if (!a || !b) continue;
      const s = borderPoint(a, b);
      const t = borderPoint(b, a);
      const d = distanceToSegment(wx, wy, s.x, s.y, t.x, t.y);
      if (d < bestD) { bestD = d; best = l.id; }
    }
    return best;
  }, []);

  /**
   * 任务 #89：画布上新建节点这一族手势（双击空白 / Alt+方向键 / 就地改名 / 闪光）。
   * 编排都在 useCanvasCreate 里，这里只把 ref 与回调递进去。
   */
  const createApi = useCanvasCreate(
    { nodesRef, camRef, sizeRef, canvasRef, selectedRef, modeRef, editingRef, flashesRef },
    {
      onSelect,
      onCreateNode,
      onRenameNode,
      pickLink,
      schedule,
    },
  );
  /** 创建 / 改名这套动作的最新引用（菜单要用，别把每次渲染的新对象当依赖）。 */
  const createApiRef = useRef(createApi);
  createApiRef.current = createApi;

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left || 0), y: e.clientY - (r?.top || 0) };
  };

  const commit = useCallback(() => {
    const cam = camRef.current;
    setCameraView({ ...cam });
    if (camCommitTimerRef.current !== null) clearTimeout(camCommitTimerRef.current);
    // 滚轮是高频连续事件：等手势停下再写回一次摄像机，避免每格都发 PATCH
    // （#89 的实测坑：落盘与后台 reload 竞态会把滚动中的画面拽回）。
    camCommitTimerRef.current = setTimeout(() => {
      camCommitTimerRef.current = null;
      const settled = camRef.current;
      callbacksRef.current.onCommitLayout({
        ...layoutRef.current,
        camera: { x: Math.round(settled.x), y: Math.round(settled.y), scale: Math.round(settled.scale * 1000) / 1000 },
      });
    }, 180);
  }, []);
  useEffect(() => () => {
    if (camCommitTimerRef.current !== null) clearTimeout(camCommitTimerRef.current);
  }, []);

  // 相机锁：就地改名中（#89）或右键菜单开着（#90）都不给手势。
  // createApi.locked 的身份是稳定的（useCanvasCreate 里是 useCallback([])），
  // 所以这个 isLocked 也稳定——指针 hook 的监听器不会每次渲染都重挂。
  const createLocked = createApi.locked;
  const isLocked = useCallback(() => createLocked() || !!menuRef.current, [createLocked]);

  /** 右键菜单：按命中目标给条目（没有 nx-sk 做不了的动作就不放条目，不留死控件）。 */
  const openMenu = useCallback((req: ContextMenuRequest) => {
    const stage = wrapRef.current?.getBoundingClientRect();
    const x = req.clientX - (stage?.left || 0);
    const y = req.clientY - (stage?.top || 0);
    const items: CanvasMenuItem[] = [];
    if (req.target.kind === 'node') {
      const key = req.target.key;
      items.push({ id: 'rename', label: '重命名', hint: '就地改标题', onSelect: () => createApiRef.current.renameAt(key) });
      items.push({ id: 'open', label: '打开块视图', onSelect: () => callbacksRef.current.onOpenBlock(key) });
      items.push({ id: 'delete', label: '删除块', danger: true, onSelect: () => callbacksRef.current.onDeleteNodes([key]) });
    } else if (req.target.kind === 'link') {
      const id = req.target.id;
      items.push({ id: 'delete-link', label: '删除连线', danger: true, onSelect: () => callbacksRef.current.onRemoveLink(id) });
    } else {
      const world = req.target.world;
      items.push({ id: 'create', label: '在此新建块', onSelect: () => createApiRef.current.createAt(world) });
    }
    menuRef.current = req;
    setMenu({ x, y, items });
  }, []);

  const closeMenu = useCallback(() => {
    menuRef.current = null;
    setMenu(null);
  }, []);

  // 任务 #90：指针手势状态机（切线 / 框选 / 多选 / 单轴锁 / 相机手势都在里面）。
  const pointer = useCanvasPointer(
    {
      nodesRef, layoutRef, camRef, sizeRef, canvasRef, modeRef, dragRef, cutRef, rectRef,
      pointerRef, hoverRef, selectionRef, cutFlashesRef, rectFadesRef, spaceRef,
    },
    {
      onSelect,
      onAddLink,
      onRemoveLink,
      onDeleteNodes,
      pickLink,
      schedule,
      isLocked,
      onContextMenu: openMenu,
      commit,
      exitLinkMode: () => setMode('select'),
    },
  );

  // ResizeObserver 同步 canvas 物理像素（devicePixelRatio）。
  // 量的是 **canvas 自己**而不是外层容器：容器里还夹着工具条与状态条，
  // 用容器尺寸会把「世界 → 视野」的映射算偏一截（点节点会点不中）。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      // 编辑器开着时把它挪到节点现在的位置（窗口/画布变了都跟）。
      createApiRef.current.syncRect();
      schedule();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [schedule]);

  // NX-PG 风格的单 RAF 主循环：只在 dirty 时绘制一帧，静止不空转。
  //
  // 生命周期要分清：**主循环只在挂载/卸载时起停**，别让它跟着 layout / mode 变。
  // 之前把它写成一个跟着 layout 走的 effect，清理函数把待画的那一帧 cancel 掉、
  // 却没把 rafRef 复位——下次 schedule() 看见 rafRef 不是 -1 就直接返回，
  // 于是「加一条链接」之后画布再也不重绘了（拖得动、看不见）。
  useEffect(() => {
    schedule();
    return () => {
      if (rafRef.current !== -1) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = -1;
      }
    };
  }, [schedule]);

  // 状态变了就标脏并要一帧：这是「什么时候该重画」的入口，与主循环解耦。
  useEffect(() => {
    dirtyRef.current = true;
    schedule();
  }, [structure, layout, selectedKey, mode, cameraView, schedule]);

  // 任务 #90：c 键切左键模式（NX-PG 的 LeftButtonModeSwitch：selectAndMove ↔ connectAndCut）。
  // nx-sk 的工具条按钮读的是同一个 mode 状态，所以两边天然同步。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'c' && e.key !== 'C') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      setMode((m) => (m === 'select' ? 'link' : 'select'));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 滚轮缩放：React 的 onWheel 是**被动**监听，preventDefault() 会报
  // "Unable to preventDefault inside passive event listener"——
  // 所以这里自己挂一个 passive:false 的原生监听（挂在 canvas 上，卸载时摘掉）。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      // 编辑期间锁相机：滚轮只用来结束编辑（编辑器那边监听 body 的 wheel 并提交）。
      if (isLocked()) return;
      const r = canvas.getBoundingClientRect();
      const steps = wheelZoomSteps(e.deltaY, e.deltaMode, sizeRef.current.h);
      if (steps === 0) return;
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      const cam = camRef.current;
      const before = viewToWorld(cam, sizeRef.current.w, sizeRef.current.h, p.x, p.y);
      const nextScale = clampScale(cam.scale * wheelZoomFactor(steps));
      const after = viewToWorld({ ...cam, scale: nextScale }, sizeRef.current.w, sizeRef.current.h, p.x, p.y);
      camRef.current = {
        scale: nextScale,
        x: cam.x + before.x - after.x,
        y: cam.y + before.y - after.y,
      };
      setZoom(Math.round(nextScale * 100));
      schedule();
      commit();
    };
    canvas.addEventListener('wheel', onWheelNative, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheelNative);
  }, [schedule, commit, isLocked]);

  const zoomBy = (factor: number) => {
    // 编辑期间锁相机：工具条上的缩放按钮也要被挡住（NX-PG 的 isCameraLocked）。
    if (isLocked()) return;
    camRef.current = { ...camRef.current, scale: clampScale(camRef.current.scale * factor) };
    setZoom(Math.round(camRef.current.scale * 100));
    schedule();
    commit();
  };

  /**
   * 双击：节点 = 打开块视图（NX-PG 双击进编辑态；nx-sk 的对应物就是打开块视图），
   * 空白 = 新建块（#89 的老逻辑，一个字没改）。
   */
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (modeRef.current !== 'select') return;
    const p = localPoint(e);
    const world = viewToWorld(camRef.current, sizeRef.current.w, sizeRef.current.h, p.x, p.y);
    const hit = hitNode(nodesRef.current, world.x, world.y);
    if (hit) {
      callbacksRef.current.onOpenBlock(hit.key);
      return;
    }
    createApiRef.current.onDoubleClick(e);
  };

  const labelOf = (key: string) => nodes.find((n) => n.key === key)?.label || key;

  return (
    <div className="canvas-stage" ref={wrapRef}>
      <div className="canvas-toolbar">
        <button
          type="button"
          className={`btn small ghost${mode === 'select' ? ' on' : ''}`}
          onClick={() => setMode('select')}
          title="选择 / 拖动节点 / 空白处框选（快捷键 c 切换）"
        >选择</button>
        <button
          type="button"
          className={`btn small ghost${mode === 'link' ? ' on' : ''}`}
          onClick={() => setMode('link')}
          title="从一个节点拖到另一个节点建立链接（快捷键 c 切换）"
        >连线</button>
        <span className="grow" />
        {toolbarExtra}
        <span className="canvas-tip">点选节点 · 拖动移动 · 双击打开块视图 · 右键拖动切线 · 空白拖动框选 · 空格拖动平移</span>
        <button type="button" className="btn small ghost icon-btn" onClick={() => zoomBy(1 / 1.15)} title="缩小" aria-label="缩小">−</button>
        <span className="canvas-zoom">{zoom}%</span>
        <button type="button" className="btn small ghost icon-btn" onClick={() => zoomBy(1.15)} title="放大" aria-label="放大">＋</button>
      </div>
      <canvas
        ref={canvasRef}
        className={`canvas-surface${mode === 'link' ? ' linking' : ''}`}
        data-testid="canvas-stage"
        data-canvas-nodes={JSON.stringify(nodes.map((n) => ({
          key: n.key, x: n.x, y: n.y, w: n.width, h: n.height, label: n.label,
        })))}
        data-canvas-camera={JSON.stringify({
          x: Math.round(cameraView.x), y: Math.round(cameraView.y), scale: cameraView.scale,
        })}
        data-canvas-links={JSON.stringify(linkSegments)}
        data-canvas-selection={JSON.stringify(selectionRef.current)}
        data-canvas-cut={JSON.stringify(cutRef.current
          ? {
            active: true,
            x1: cutRef.current.startX, y1: cutRef.current.startY,
            x2: cutRef.current.curX, y2: cutRef.current.curY,
            nodes: cutRef.current.nodeKeys, links: cutRef.current.linkIds,
          }
          : { active: false, nodes: [], links: [] })}
        data-canvas-select-rect={JSON.stringify(rectRef.current
          ? (() => {
            const r = rectBetween(
              { x: rectRef.current.startX, y: rectRef.current.startY },
              { x: rectRef.current.curX, y: rectRef.current.curY },
            );
            return { x: r.x, y: r.y, w: r.width, h: r.height };
          })()
          : null)}
        onPointerDown={pointer.onPointerDown}
        onPointerMove={pointer.onPointerMove}
        onPointerUp={pointer.onPointerUp}
        onPointerCancel={pointer.onPointerCancel}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      />
      {/* 右键菜单（任务 #90）：DOM 覆盖层，键盘可达，Esc 关。 */}
      {menu ? (
        <CanvasContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={closeMenu} />
      ) : null}
      <div className="canvas-status">
        节点 {nodes.length} · 链接 {layout.links.length}
      </div>
      {/* 链接清单：画布之外也能「查看链接」，并给删除一个明确的入口。 */}
      {layout.links.length ? (
        <ul className="canvas-links" aria-label="块间链接">
          {layout.links.map((l) => (
            <li key={l.id} className="canvas-link-row" data-canvas-link={l.id}>
              <span className="canvas-link-text">{labelOf(l.from)} → {labelOf(l.to)}</span>
              <button
                type="button"
                className="btn small ghost canvas-link-del"
                title="删除这条链接"
                aria-label={`删除链接 ${labelOf(l.from)} 到 ${labelOf(l.to)}`}
                onClick={() => onRemoveLink(l.id)}
              >×</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
