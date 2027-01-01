// 任务 #89：画布上「新建节点」这一族手势的编排。
//
// 为什么单独一个文件：CanvasStage.tsx 已经是画布交互的大头，
// 「创建」自成一个闭环（双击 → 建块 → 闪一下 → 就地改名 → 锁相机 → 提交/放弃），
// 拆出来之后 CanvasStage 只剩「怎么响应指针」，两边都好读。
//
// 语义照 NX-PG（`core/stage/stageManager/concreteMethods/StageNodeAdder.tsx`、
// `core/service/controlService/controller/concrete/utilsControl.tsx`、
// `core/render/domElement/inputElement.tsx`）：
//   双击空白 → 建节点（以点击点为中心）→ 选中 → EntityCreateFlashEffect 闪一下
//   → textNodeInEditModeByUUID → editTextNode（锁相机 + body 上的 textarea）。
import { useCallback, useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, MutableRefObject } from 'react';
import { NODE_HEIGHT, NODE_WIDTH, type CanvasNode } from '../../../../shared/canvasLayout.ts';
import {
  centeredNodePosition, directionNodePosition, NEW_NODE_PLACEHOLDER, type CanvasDirection,
} from '../../../../shared/canvasCreate.ts';
import {
  FLASH_FRAMES, hitNode, viewToWorld, worldToView,
  type CameraState, type FlashEffect,
} from './canvasRender.ts';
import { openNodeEditor, type NodeEditorHandle, type NodeEditorRect } from './canvasNodeEditor.ts';

export interface CanvasCreateRefs {
  nodesRef: MutableRefObject<CanvasNode[]>;
  camRef: MutableRefObject<CameraState>;
  sizeRef: MutableRefObject<{ w: number; h: number }>;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  selectedRef: MutableRefObject<string>;
  modeRef: MutableRefObject<'select' | 'link'>;
  /** 正在改名的节点 key（画布上不画它的标题，避免与浮层叠字）。 */
  editingRef: MutableRefObject<string>;
  /** 正在跑的创建闪光。 */
  flashesRef: MutableRefObject<FlashEffect[]>;
}

export interface CanvasCreateHandlers {
  onSelect: (key: string) => void;
  onCreateNode: (pos: { x: number; y: number }) => Promise<string | undefined>;
  onRenameNode: (key: string, name: string) => void;
  /** 命中连线（双击在已有连线上要中止）。 */
  pickLink: (wx: number, wy: number) => string;
  /** 要一帧（画布是脏标记驱动的）。 */
  schedule: () => void;
}

export interface CanvasCreateApi {
  /** 双击空白处建节点（挂到 canvas 的 onDoubleClick）。 */
  onDoubleClick: (e: ReactMouseEvent<HTMLCanvasElement>) => void;
  /** 正在就地改名 → 相机锁着（不能平移 / 缩放 / 拖节点）。 */
  locked: () => boolean;
  /** 窗口/画布尺寸变了 → 把编辑器挪到节点现在的位置（NX-PG 的 syncTextareaPositionWithNode）。 */
  syncRect: () => void;
  /**
   * 任务 #90：右键菜单「在此新建块」复用**同一套**创建逻辑（不另写一份）：
   * 落点仍是以点击点为中心（centeredNodePosition），后面照样是选中 → 闪光 → 就地改名。
   */
  createAt: (world: { x: number; y: number }) => void;
  /** 任务 #90：右键菜单「重命名」复用**同一个**就地改名编辑器。 */
  renameAt: (key: string) => void;
}

export function useCanvasCreate(refs: CanvasCreateRefs, handlers: CanvasCreateHandlers): CanvasCreateApi {
  const { nodesRef, camRef, sizeRef, canvasRef, selectedRef, modeRef, editingRef, flashesRef } = refs;
  const { onSelect, onCreateNode, onRenameNode, pickLink, schedule } = handlers;

  /** 就地改名编辑器（挂在 document.body）。 */
  const editorRef = useRef<NodeEditorHandle | null>(null);
  /** 正在编辑的节点在**世界坐标**里的位置（编辑器要贴着它落）。 */
  const editingPosRef = useRef<{ x: number; y: number } | null>(null);
  const flashRafRef = useRef(-1);

  // 闪光的帧推进：递归入口放 ref 里（避免 TS 对自引用推断报错）。
  const flashLoopRef = useRef<() => void>(() => {});
  flashLoopRef.current = () => {
    if (flashRafRef.current !== -1) return;
    flashRafRef.current = requestAnimationFrame(() => {
      flashRafRef.current = -1;
      const list = flashesRef.current;
      if (!list.length) return;
      for (const f of list) f.t += 1;
      flashesRef.current = list.filter((f) => f.t <= FLASH_FRAMES);
      schedule();
      if (flashesRef.current.length) flashLoopRef.current();
    });
  };

  /** 节点标题在屏幕上的矩形（编辑器要贴着它落）。 */
  const titleRect = useCallback((pos: { x: number; y: number }): NodeEditorRect => {
    const cam = camRef.current;
    const s = cam.scale;
    const r = canvasRef.current?.getBoundingClientRect();
    const p = worldToView(cam, sizeRef.current.w, sizeRef.current.h, pos.x, pos.y);
    return {
      left: (r?.left || 0) + p.x + 12 * s,
      top: (r?.top || 0) + p.y + 24 * s,
      width: Math.max(24, (NODE_WIDTH - 24) * s),
      fontSize: Math.max(8, 13 * s),
    };
  }, [camRef, canvasRef, sizeRef]);

  /** 打开就地改名编辑器（NX-PG 的 editTextNode：锁相机 + body 上的 textarea）。 */
  const openEditor = useCallback((key: string, pos: { x: number; y: number }) => {
    const label = nodesRef.current.find((n) => n.key === key)?.label || NEW_NODE_PLACEHOLDER;
    editingRef.current = key;
    editingPosRef.current = { x: pos.x, y: pos.y };
    schedule();
    editorRef.current = openNodeEditor({
      value: label,
      rect: titleRect(pos),
      onCommit: (value) => {
        editorRef.current = null;
        editingRef.current = '';
        editingPosRef.current = null;
        schedule();
        const text = value.trim();
        // 空标题不提交：服务端的字段名不能为空，提交了节点就只剩一个 key。
        if (!text) return;
        // 没改就不写回（省一次请求，语义也不变）。
        if (text === label) return;
        onRenameNode(key, text);
      },
    });
  }, [nodesRef, onRenameNode, schedule, titleRect]);

  /** 建块 → 选中 → 闪一下 → 就地改名。 */
  const createNodeAt = useCallback(async (pos: { x: number; y: number }) => {
    const key = await onCreateNode(pos);
    if (!key) return;
    // 选中新节点（NX-PG 的 selectCurrent：清掉别的选中，只留这一个）。
    onSelect(key);
    // 创建闪光（NX-PG 的 EntityCreateFlashEffect.fromCreateEntity）。
    flashesRef.current = [
      ...flashesRef.current,
      { x: pos.x, y: pos.y, width: NODE_WIDTH, height: NODE_HEIGHT, t: 0 },
    ];
    flashLoopRef.current();
    // 立刻就地改名：光标已经在标题上。
    openEditor(key, pos);
  }, [onCreateNode, onSelect, openEditor]);

  /** 双击空白处建节点（NX-PG 的 ControllerEntityCreate.mouseDoubleClick）。 */
  const onDoubleClick = useCallback((e: ReactMouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;                 // 只认左键（NX-PG 同）
    if (modeRef.current !== 'select') return;    // 连线模式不新建
    if (editorRef.current) return;              // 正在改名 → 不新建
    const rect = canvasRef.current?.getBoundingClientRect();
    const p = { x: e.clientX - (rect?.left || 0), y: e.clientY - (rect?.top || 0) };
    const world = viewToWorld(camRef.current, sizeRef.current.w, sizeRef.current.h, p.x, p.y);
    // 命中已有节点 / 已有连线 → 中止（NX-PG 的 isEntityOnLocation / isAssociationOnLocation）。
    if (hitNode(nodesRef.current, world.x, world.y)) return;
    if (pickLink(world.x, world.y)) return;
    void createNodeAt(centeredNodePosition(world.x, world.y));
  }, [camRef, canvasRef, createNodeAt, modeRef, nodesRef, pickLink]);

  // 方向键建节点：NX-PG 的 A-arrowup / arrowright / arrowleft / arrowdown。
  // 它的 emacs 记法里 "A-" 是 **Alt 修饰键**（nx-pg 的 utils/emacs.tsx：
  // `if (event.altKey) modifiers.push("A")`），所以这里是 Alt + 方向键。
  useEffect(() => {
    const dirOf = (key: string): CanvasDirection | '' => {
      if (key === 'ArrowUp') return 'up';
      if (key === 'ArrowDown') return 'down';
      if (key === 'ArrowLeft') return 'left';
      if (key === 'ArrowRight') return 'right';
      return '';
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const dir = dirOf(e.key);
      if (!dir) return;
      const t = e.target as HTMLElement | null;
      // 输入框里的按键归输入框（就地编辑器的 textarea 会 stopPropagation，这里是双保险）。
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (editorRef.current) return;            // 正在改名 → 不新建
      if (modeRef.current !== 'select') return;
      const sel = selectedRef.current;
      if (!sel) return;
      // 前提：恰好选中一个节点（NX-PG 的 selectedEntities.length !== 1 就返回）。
      const anchor = nodesRef.current.find((n) => n.key === sel);
      if (!anchor) return;
      e.preventDefault();
      const pos = directionNodePosition(
        { x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height },
        dir,
      );
      void createNodeAt(pos);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createNodeAt, modeRef, nodesRef, selectedRef]);

  // 卸载时收干净：编辑器与闪光的 RAF 都不能留下。
  useEffect(() => () => {
    if (flashRafRef.current !== -1) {
      cancelAnimationFrame(flashRafRef.current);
      flashRafRef.current = -1;
    }
    flashesRef.current = [];
    if (editorRef.current) {
      editorRef.current.destroy();
      editorRef.current = null;
    }
  }, []);

  // locked 要**稳定身份**：画布的指针/滚轮守卫会拿它当依赖，
  // 每次渲染换身份会让那些 effect 反复重挂监听器。
  const locked = useCallback(() => !!editorRef.current, []);

  /** 画布尺寸变了 → 编辑器跟着节点走（NX-PG 的 syncTextareaPositionWithNode）。 */
  const syncRect = useCallback(() => {
    if (!editorRef.current || !editingPosRef.current) return;
    editorRef.current.setRect(titleRect(editingPosRef.current));
  }, [titleRect]);

  return {
    onDoubleClick,
    locked,
    syncRect,
    /** 右键菜单的「在此新建块」：与双击建块同一套逻辑。 */
    createAt: (world: { x: number; y: number }) => {
      void createNodeAt(centeredNodePosition(world.x, world.y));
    },
    /** 右键菜单的「重命名」：与双击建块后的就地改名是同一个编辑器。 */
    renameAt: (key: string) => {
      const n = nodesRef.current.find((x) => x.key === key);
      if (!n) return;
      openEditor(key, { x: n.x, y: n.y });
    },
  };
}
