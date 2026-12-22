// 正文板的拖拽引擎：**元素注册表 + 落点栈 + 窗口级监听**。
//
// 形状来自两个参考仓库（都读过源码，取其形状不引其代码）：
//   · pragmatic-drag-and-drop `make-drop-target.ts` / `lifecycle-manager.ts`：
//     落点按**元素**登记（`data-drop-target` 属性 + Map），一次拖拽里沿 DOM 往上收**一摞**落点
//     （内 → 外），`canDrop` 过滤；dragover / drop / dragend 由**窗口级 capture 监听**统一拥有，
//     最内层落点说了算。
//   · dnd-kit `useSortable`：可拖与可接是实体**自己声明**的能力，把手（handle）与元素分离。
//
// 与旧实现的差别（为什么重写）：旧版每个落点自己挂 React 的 onDragOver/onDrop，
// 靠事件冒泡决定「谁接」，嵌套的落点（块在面板里）要么互相抢、要么得靠每个组件手写守卫；
// 现在落点关系由 DOM 决定，组件只声明「我接什么、接住做什么」。
//
// 三个概念：
//   · **可拖的（draggable）**：声明「我能被拖」，给出手把与载荷。
//   · **可接的（droppable）**：声明「我能接什么」（accept：按载荷 kind 与字段类型过滤）+ 接住做什么。
//   · **落点栈**：指针下面从内到外所有接受该载荷的落点；**最内层**的那个负责这次松手。
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type DragEvent as ReactDragEvent, type ReactNode,
} from 'react';
import { accepts, payloadId, type DragPayload, type DropAccept } from './payload.ts';
import { createAutoScroll } from './autoScroll.ts';

/** 落点方向：上/下缘 = 插到前/后；左/右缘 = 并排；不分缘 = 放进容器。 */
export type DropEdge = 'before' | 'after' | 'left' | 'right';

/** 松手时交给落点的上下文：指针位置 + 落在目标的哪个方向。 */
export interface DropContext {
  edge: DropEdge;
  x: number;
  y: number;
}

/** 一个落点的声明。 */
export interface DropTargetDef {
  /** 落点 id（同一时刻唯一；渲染态靠它判断「悬停在我上面」）。 */
  id: string;
  /** 接受条件：不传 = 全收。 */
  accept?: DropAccept;
  /**
   * 'y'：上/下缘 → before/after；'x'：左/右缘 → left/right；
   * 'both'：先看左右侧带（块宽 ≥ 160px 才成立，各约 22%），否则按上/下缘；
   * 不传 = 不分缘（放进容器）。
   */
  axis?: 'y' | 'x' | 'both';
  /** 接住时做什么（只会被**最内层**的落点调用一次）。 */
  onDrop: (payload: DragPayload, ctx: DropContext) => void;
}

interface Over {
  id: string;
  edge: DropEdge;
}

interface DragContextValue {
  /** 正在拖的载荷（null = 没在拖）。渲染态。 */
  payload: DragPayload | null;
  /** 最内层落点 + 落在它的哪一半。 */
  over: Over | null;
  /** 整条落点栈（内 → 外）的 id。 */
  overIds: string[];
  /** **同步**读当前拖拽态（落点判定必须读 ref，不能读 state——那一拍渲染还没到）。 */
  current: () => { payload: DragPayload | null; over: Over | null };
  register: (el: Element, def: DropTargetDef) => () => void;
  begin: (payload: DragPayload) => void;
  finish: () => void;
}

const DragContext = createContext<DragContextValue | null>(null);

export function DragProvider({ children }: { children: ReactNode }) {
  const registry = useRef(new Map<Element, DropTargetDef>());
  // **载荷住在 ref 里**（同步可读）：dragstart 之后紧跟着就是 dragover/drop，
  // 落点判定一律读 ref；渲染态另存一份 state，只用来画反馈。
  const live = useRef<{ payload: DragPayload | null; over: Over | null; stack: string[] }>({ payload: null, over: null, stack: [] });
  const [payload, setPayload] = useState<DragPayload | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [overIds, setOverIds] = useState<string[]>([]);
  const scroller = useRef(createAutoScroll());

  const clearOver = useCallback(() => {
    if (!live.current.stack.length && !live.current.over) return;
    live.current.over = null;
    live.current.stack = [];
    setOver(null);
    setOverIds([]);
  }, []);

  const register = useCallback((el: Element, def: DropTargetDef) => {
    registry.current.set(el, def);
    return () => { registry.current.delete(el); };
  }, []);

  const begin = useCallback((p: DragPayload) => {
    live.current.payload = p;
    live.current.over = null;
    live.current.stack = [];
    setPayload(p);
    setOver(null);
    setOverIds([]);
  }, []);

  const finish = useCallback(() => {
    scroller.current.stop();
    if (!live.current.payload) return;
    live.current.payload = null;
    live.current.over = null;
    live.current.stack = [];
    setPayload(null);
    setOver(null);
    setOverIds([]);
  }, []);

  // 窗口级 capture 监听：一次拖拽只有这一处拥有 dragover / drop / dragend。
  useEffect(() => {
    /** 指针落在目标块的哪个方向：上/下 → 前/后，左/右 → 并排（设计 §三）。 */
    const edgeOf = (el: Element, axis: DropTargetDef['axis'], x: number, y: number): DropEdge => {
      if (!axis) return 'after'; // 放进容器：不分缘，接尾
      const r = el.getBoundingClientRect();
      if (axis === 'x') return x - r.left > r.width / 2 ? 'right' : 'left';
      if (axis === 'y') return y - r.top > r.height / 2 ? 'after' : 'before';
      // both：先看左右侧带（太窄的块不给并排——半列里再并排就点不中了）
      const zone = r.width >= 160 ? Math.min(56, r.width * 0.22) : 0;
      if (zone > 0 && x - r.left <= zone) return 'left';
      if (zone > 0 && r.right - x <= zone) return 'right';
      return y - r.top > r.height / 2 ? 'after' : 'before';
    };

    /** 从事件目标沿 DOM 往上收落点（内 → 外），只留接受当前载荷的。 */
    const resolve = (target: EventTarget | null, x: number, y: number) => {
      const hits: Array<{ def: DropTargetDef; edge: DropEdge }> = [];
      let el = target instanceof Element ? target : null;
      while (el) {
        if (el.hasAttribute('data-drop-target')) {
          const def = registry.current.get(el);
          if (def && live.current.payload && accepts(def.accept, live.current.payload)) {
            hits.push({ def, edge: edgeOf(el, def.axis, x, y) });
          }
        }
        el = el.parentElement;
      }
      return hits;
    };

    const onOver = (e: DragEvent) => {
      const p = live.current.payload;
      if (!p) return; // 不是本板的拖拽（OS 文件、别的列表）→ 一律放行
      const hits = resolve(e.target, e.clientX, e.clientY);
      scroller.current.update(e.clientX, e.clientY, e.target);
      if (!hits.length) { clearOver(); return; }
      // 注意：必须 preventDefault 浏览器才允许 drop；只在「有落点接」时才放行。
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const inner = hits[0];
      const ids = hits.map((h) => h.def.id);
      const cur = live.current;
      if (cur.over?.id !== inner.def.id || cur.over.edge !== inner.edge || cur.stack.length !== ids.length) {
        cur.over = { id: inner.def.id, edge: inner.edge };
        cur.stack = ids;
        setOver(cur.over);
        setOverIds(ids);
      }
    };
    const onDrop = (e: DragEvent) => {
      const p = live.current.payload;
      if (!p) return;
      const hits = resolve(e.target, e.clientX, e.clientY);
      finish();
      if (!hits.length) return;
      e.preventDefault();
      e.stopPropagation(); // 这一次松手归最内层落点，别再往下传给别的处理器
      hits[0].def.onDrop(p, { edge: hits[0].edge, x: e.clientX, y: e.clientY });
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) clearOver(); // 离开窗口（或拖拽收尾）：清掉悬停态
    };
    const onEnd = () => finish();

    window.addEventListener('dragover', onOver, true);
    window.addEventListener('dragenter', onOver, true);
    window.addEventListener('dragleave', onLeave, true);
    window.addEventListener('drop', onDrop, true);
    window.addEventListener('dragend', onEnd, true);
    return () => {
      window.removeEventListener('dragover', onOver, true);
      window.removeEventListener('dragenter', onOver, true);
      window.removeEventListener('dragleave', onLeave, true);
      window.removeEventListener('drop', onDrop, true);
      window.removeEventListener('dragend', onEnd, true);
    };
  }, [clearOver, finish]);

  const value = useMemo<DragContextValue>(() => ({
    payload, over, overIds,
    current: () => ({ payload: live.current.payload, over: live.current.over }),
    register, begin, finish,
  }), [payload, over, overIds, register, begin, finish]);

  return <DragContext.Provider value={value}>{children}</DragContext.Provider>;
}

export function useDragContext(): DragContextValue {
  const ctx = useContext(DragContext);
  if (!ctx) throw new Error('useDragContext 必须在 <DragProvider> 里用');
  return ctx;
}

/** 读拖拽态（画反馈用）：当前载荷 + 最内层落点。 */
export function useDragState() {
  const { payload, over, overIds } = useDragContext();
  return { payload, over, overIds };
}

/**
 * 拖影：一枚紧凑的 chip，而不是「整块面板」的浏览器默认虚影
 * （pragmatic-drag-and-drop 的 `set-custom-native-drag-preview` 同一思路）。
 */
function setChipPreview(dt: DataTransfer, preview: { title: string; sub?: string }) {
  const el = document.createElement('div');
  el.className = 'dnd-chip';
  el.setAttribute('aria-hidden', 'true');
  const title = document.createElement('span');
  title.className = 'dnd-chip-title';
  title.textContent = preview.title;
  el.appendChild(title);
  if (preview.sub) {
    const sub = document.createElement('span');
    sub.className = 'dnd-chip-sub';
    sub.textContent = preview.sub;
    el.appendChild(sub);
  }
  document.body.appendChild(el);
  try { dt.setDragImage(el, 14, 14); } catch { /* 个别环境不支持：退回默认虚影 */ }
  setTimeout(() => el.remove(), 0);
}

/**
 * 可拖的：返回该挂到**把手**上的属性。
 *
 * `handle` 与 `element` 分离（dnd-kit 的做法）：块头是把手、块是元素——
 * 于是「块体里选词」不会误触发拖动。
 */
export function useDraggable(options: {
  /** 载荷：谁在被拖、从哪来、是什么类型。 */
  payload: DragPayload;
  /** 拖影 chip 的文字（不传 = 用浏览器默认虚影）。 */
  preview?: { title: string; sub?: string };
}): { handleProps: { draggable: boolean; onDragStart: (e: ReactDragEvent) => void } } {
  const { payload, preview } = options;
  const { begin } = useDragContext();

  const handleProps = useMemo(() => ({
    draggable: true,
    onDragStart: (e: ReactDragEvent) => {
      // 把手上的按钮/输入不触发拖动（否则点按钮会变成拖块）。
      if ((e.target as HTMLElement).closest('button, input, textarea, select, a')) {
        e.preventDefault();
        return;
      }
      try { e.dataTransfer.setData('text/plain', payloadId(payload)); } catch { /* 某些浏览器限制 */ }
      e.dataTransfer.effectAllowed = 'move';
      if (preview) setChipPreview(e.dataTransfer, preview);
      begin(payload);
    },
  }), [begin, payload, preview]);

  return { handleProps };
}

/**
 * 可接的：返回该挂到**落点元素**上的属性（callback ref + `data-drop-target`）+ 悬停态。
 *
 * `onDrop` 是落点自己的动作：引擎只管「谁接、谁悬停、落在哪一半」，
 * 「接住之后做什么」（挪进这个组 / 移出所有组 / 换面板顺序）由领域层决定。
 */
export function useDroppable(def: DropTargetDef): {
  targetProps: { 'data-drop-target': string; ref: (el: Element | null) => void };
  isOver: boolean;
  isInnermost: boolean;
  edge: DropEdge;
} {
  const { register, over, overIds } = useDragContext();
  // 登记的是**代理**：accept / onDrop 每次读最新闭包，登记本身不随渲染反复解绑重绑。
  const latest = useRef(def);
  latest.current = def;
  const [el, setEl] = useState<Element | null>(null);

  useEffect(() => {
    if (!el) return undefined;
    const proxy: DropTargetDef = {
      id: latest.current.id,
      get accept() { return latest.current.accept; },
      get axis() { return latest.current.axis; },
      onDrop: (p, c) => latest.current.onDrop(p, c),
    };
    return register(el, proxy);
  }, [el, register]);

  const id = def.id;
  const isInnermost = over?.id === id;
  return {
    targetProps: { 'data-drop-target': id, ref: setEl },
    isOver: overIds.includes(id),
    isInnermost,
    edge: isInnermost ? over!.edge : 'after',
  };
}
