// 正文板的拖拽引擎：**实体注册表 + 载荷 + 落点过滤**（形状借鉴 dnd-kit）。
//
// 为什么自己写而不是引库：正文板已经用 react-grid-layout 做网格布局，再叠一套
// DnD 库会有两套坐标系打架；我们要的只是「注册表 + 载荷 + 落点过滤」三件套，
// 约 200 行就够，而这一层的收益（载荷协议）与库无关。详见 docs/ui-modular-drag.md。
//
// 三个概念：
//   · **可拖的（draggable）**：自己声明「我能被拖」，并给出手把（handle 与元素分离）。
//   · **可接的（droppable）**：自己声明「我能接什么」（accept：按载荷 kind 与字段类型过滤）。
//   · **拖拽态（dragging）**：当前正在拖的载荷 + 悬停的落点 id。
//
// 与旧机制的关系：正文板的**跨组拖拽**与**面板排序**都走这里；
// 侧栏与模板编辑器的列表排序仍用旧的 useListDrag（那是「单列表内排序」，不是本引擎的职责）。
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type DragEvent as ReactDragEvent, type ReactNode,
} from 'react';
import { accepts, type DragPayload, type DropAccept } from './payload.ts';

export interface DragState {
  /** 正在拖的载荷（null = 没在拖）。 */
  payload: DragPayload | null;
  /** 当前悬停的落点 id。 */
  over: string | null;
}

interface DragContextValue {
  state: DragState;
  /** **同步**读当前拖拽态（落点判定必须读 ref，不能读 state——那一拍渲染还没到）。 */
  current: () => { payload: DragPayload | null; over: string | null };
  /** 登记一个可接的落点（id + 接受条件）。 */
  registerDroppable: (id: string, accept?: DropAccept) => void;
  unregisterDroppable: (id: string) => void;
  /** 拖起：登记载荷。 */
  begin: (payload: DragPayload) => void;
  /** 拖拽结束（无论有没有人接）：清空拖拽态。 */
  finish: () => void;
  /** 悬停到某个落点（或离开）。 */
  hover: (id: string | null) => void;
}

const DragContext = createContext<DragContextValue | null>(null);

export function DragProvider({ children }: { children: ReactNode }) {
  const droppables = useRef(new Map<string, DropAccept | undefined>());
  // **载荷住在 ref 里**（同步可读）：dragstart 之后紧跟着就是 dragover/drop，
  // 若用 state 存载荷，那一拍 setState 会触发一次重渲染——原生拖拽正在进行的
  // 元素被换掉，拖拽就断了（旧实现踩过这个坑：落点判定一律读 ref）。
  const live = useRef<{ payload: DragPayload | null; over: string | null }>({ payload: null, over: null });
  const [over, setOver] = useState<string | null>(null);

  const registerDroppable = useCallback((id: string, accept?: DropAccept) => {
    droppables.current.set(id, accept);
  }, []);
  const unregisterDroppable = useCallback((id: string) => {
    droppables.current.delete(id);
  }, []);
  const begin = useCallback((payload: DragPayload) => {
    live.current.payload = payload;
    live.current.over = null;
    setOver(null);
  }, []);
  const finish = useCallback(() => {
    live.current.payload = null;
    live.current.over = null;
    setOver(null);
  }, []);
  const hover = useCallback((id: string | null) => {
    if (live.current.over === id) return;
    live.current.over = id;
    setOver(id);
  }, []);

  const value = useMemo<DragContextValue>(() => ({
    state: { payload: live.current.payload, over },
    current: () => live.current,
    registerDroppable, unregisterDroppable, begin, finish, hover,
  }), [over, registerDroppable, unregisterDroppable, begin, finish, hover]);

  return <DragContext.Provider value={value}>{children}</DragContext.Provider>;
}

export function useDragContext(): DragContextValue {
  const ctx = useContext(DragContext);
  if (!ctx) throw new Error('useDragContext 必须在 <DragProvider> 里用');
  return ctx;
}

/**
 * 可拖的：返回该挂到**把手**上的属性 。
 *
 * `handle` 与 `element` 分离（dnd-kit 的做法 ）：块头是把手、块是元素 ——
 * 于是「块体里选词」不会误触发拖动 。
 */
export function useDraggable(options: {
  /** 载荷：谁在被拖、从哪来、是什么类型 。 */
  payload: DragPayload;
}): { handleProps: { draggable: boolean; onDragStart: (e: ReactDragEvent) => void; onDragEnd: () => void } } {
  const { payload } = options;
  const { begin, finish } = useDragContext();

  const handleProps = useMemo(() => ({
    draggable: true,
    onDragStart: (e: ReactDragEvent) => {
      // 把手上的按钮/输入不触发拖动（否则点按钮会变成拖块）。
      if ((e.target as HTMLElement).closest('button, input, textarea, select, a')) {
        e.preventDefault();
        return;
      }
      try { e.dataTransfer.setData('text/plain', payload.kind === 'field' ? payload.key : payload.id); } catch { /* 某些浏览器限制 */ }
      e.dataTransfer.effectAllowed = 'move';
      begin(payload);
    },
    onDragEnd: () => finish(),
  }), [begin, finish, payload]);

  return { handleProps };
}

/**
 * 可接的：返回该挂到**落点元素**上的属性 + 「正悬停在我上面」的布尔 。
 *
 * `onDropPayload` 是落点自己的动作 ：引擎只管「谁接、谁悬停」，
 * 「接住之后做什么」（挪进这个组 / 移出所有组 / 换面板顺序）由领域层决定 。
 */
export function useDroppable(options: {
  id: string;
  /** 接受条件：不传 = 全收 。 */
  accept?: DropAccept;
  /** 接住时做什么 。 */
  onDropPayload?: (payload: DragPayload) => void;
}): {
  dropProps: { onDragOver: (e: ReactDragEvent) => void; onDragLeave: () => void; onDrop: (e: ReactDragEvent) => void };
  isOver: boolean;
} {
  const { id, accept, onDropPayload } = options;
  const { registerDroppable, unregisterDroppable, state, current, hover, finish } = useDragContext();

  useEffect(() => {
    registerDroppable(id, accept);
    return () => unregisterDroppable(id);
  }, [id, accept, registerDroppable, unregisterDroppable]);

  const isOver = state.over === id;

  const dropProps = useMemo(() => ({
    onDragOver: (e: ReactDragEvent) => {
      // 载荷读 ref（同步）：dragstart 之后的那一拍渲染还没到，state 里还是旧的。
      const payload = current().payload;
      if (!payload || !accepts(accept, payload)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      hover(id);
    },
    onDragLeave: () => {
      if (current().over === id) hover(null);
    },
    onDrop: (e: ReactDragEvent) => {
      const payload = current().payload;
      if (!payload) return;
      if (!accepts(accept, payload)) return;
      e.preventDefault();
      e.stopPropagation();
      hover(null);
      finish();
      onDropPayload?.(payload);
    },
  }), [accept, current, finish, hover, id, onDropPayload]);

  return { dropProps, isOver };
}
