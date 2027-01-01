// 任务 #87：画布视图容器——把条目的结构树映射成画布节点，把画布链接持久化到条目。
//
// 与块视图（EntryDetailColumn / BlockBoard）共用同一份 `structure` 与 `draft`，
// 因此画布上的每个节点与块视图的 `[data-block]` 一一对应（key 相同、标题同源）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import type { CanvasLayout } from '../../../../shared/model.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import {
  addCanvasLink, parseCanvasLayout, pruneCanvasLinks, removeCanvasLink,
} from '../../../../shared/canvasLayout.ts';
import { NEW_NODE_PLACEHOLDER } from '../../../../shared/canvasCreate.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import CanvasStage from './CanvasStage.tsx';
import ViewModeSegment from './ViewModeSegment.tsx';
import type { EntryViewMode } from './useEntryViewMode.ts';
import type { Draft, EntryDetail } from './viewTypes.ts';

export interface CanvasViewProps {
  detail: EntryDetail | null;
  draft: Draft | null;
  structure: BlockView[];
  /** 当前呈现（画布态下工具条里那颗分段控件要显示当前段）。 */
  viewMode: EntryViewMode;
  /** 切呈现方式（画布态下也能切走）。 */
  onSetViewMode: (mode: EntryViewMode) => void;
  /** 当前块视图选中/定位的块 key，双向同步。 */
  selectedKey: string;
  onSelect: (key: string) => void;
  /** 画布改完布局后写回（不重读整条，避免冲掉草稿）。 */
  onLayoutSaved: (canvas: CanvasLayout) => void;
  /** 双击节点回到块视图并定位到该块。 */
  onOpenBlock: (key: string) => void;
  /**
   * 任务 #89：重读当前条目（结构树要带上刚建的块、刚改的标题）。
   * 只读动作，不改条目，所以不进 guard。
   */
  onReloadEntry: () => void;
}

export default function EntryCanvasView({
  detail, draft, structure, viewMode, onSetViewMode, selectedKey, onSelect, onLayoutSaved, onOpenBlock,
  onReloadEntry,
}: CanvasViewProps) {
  const { toast, guard } = useStore();
  // 重读条目的回调由父组件内联给出（身份每次渲染都变），这里存一份 ref：
  // 下游的 useCallback 才不会跟着它一起变。
  const reloadRef = useRef(onReloadEntry);
  reloadRef.current = onReloadEntry;
  const entryId = detail?.id || draft?.id || '';
  const [layout, setLayout] = useState<CanvasLayout>(() => parseCanvasLayout(detail?.canvas));
  // 拖动期间只改本地 ref 与 canvas，松手后节流写一次后端；未落盘前切条目/切视图先 flush。
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const pendingRef = useRef<CanvasLayout | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryRef = useRef(entryId);
  /** flush 的最新引用：effect 里要用，但不想把它当依赖（它每渲染换一次身份）。 */
  const flushRef = useRef<() => Promise<void>>(async () => {});

  // 切条目：从服务端下发的 canvas 还原（节点坐标、链接、摄像机）。
  //
  // 注意（任务 #88）：切换视图会在后台重读整条，重读回来的 detail.canvas 是**新的一份**
  // （对象换了身份），这个 effect 就跟着再跑一次。此刻若用户正在拖节点（本地有一份
  // 没落盘的布局），拿服务端那份覆盖会把这一拖吃掉——所以有 pending 就保留本地的，
  // 并重新排一次落盘。
  //
  // 任务 #91：摄像机在 CanvasStage 里是滚动中实时变的，落盘要等手势停下（180ms），
  // 而 detail?.canvas 可能因别的动作（视图切换/建块/保存）更早回来。
  // 视角字段不参与结构树，所以服务端发来的 camera 落后于本地时不回灌它，
  // 避免滚动中把相机拉回旧位置；节点坐标与链接仍照常还原。
  useEffect(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (pendingRef.current) {
      timerRef.current = setTimeout(() => { void flushRef.current(); }, 320);
      return;
    }
    const next = parseCanvasLayout(detail?.canvas);
    const curCam = layoutRef.current.camera;
    if (curCam && next.camera
      && (curCam.x !== next.camera.x || curCam.y !== next.camera.y || curCam.scale !== next.camera.scale)) {
      setLayout({ ...next, camera: curCam });
      return;
    }
    setLayout(next);
  }, [entryId, detail?.canvas]);

  const flush = useCallback(async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    const pending = pendingRef.current;
    pendingRef.current = null;
    const id = entryRef.current;
    if (!pending || !id) return;
    try {
      await api(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: { canvas: pending } });
      onLayoutSaved(pending);
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [onLayoutSaved, toast]);
  entryRef.current = entryId;
  flushRef.current = flush;

  useEffect(() => () => { void flush(); }, [flush]);

  const saveLayout = useCallback((next: CanvasLayout) => {
    setLayout(next);
    layoutRef.current = next;
    pendingRef.current = next;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void flush(); }, 320);
  }, [flush]);

  const liveKeys = useMemo(() => new Set(structure.map((n) => n.key)), [structure]);

  const addLink = useCallback((from: string, to: string) => {
    if (!entryId) return;
    const next = addCanvasLink(layoutRef.current, from, to, liveKeys);
    if (next === layoutRef.current) return;
    saveLayout(next);
    toast('已建立块间链接');
  }, [entryId, liveKeys, saveLayout, toast]);

  const removeLink = useCallback((id: string) => {
    if (!entryId) return;
    const next = removeCanvasLink(layoutRef.current, id);
    if (next === layoutRef.current) return;
    saveLayout(next);
    toast('已删除链接');
  }, [entryId, saveLayout, toast]);

  /**
   * 任务 #89：画布上新建块。
   * 改条目的动作一律走 store 的 guard（跟面板里的 addBlockAfter / setBlock 同一条纪律）；
   * 字段 key 由服务端生成（哈希），面板不自己造。
   */
  const createBlock = useCallback(async (name: string) => guard(async () => {
    if (!entryId) return undefined;
    const res = await api<{ added?: { key?: string } }>(`/api/entries/${encodeURIComponent(entryId)}/blocks`, {
      method: 'POST', body: { name, type: DEFAULT_FIELD_TYPE },
    });
    const key = String(res?.added?.key || '');
    return key || undefined;
  })(), [entryId, guard]);

  /** 任务 #89：就地改名提交——标题写回块（字段名用 name，服务端映射成 label）。 */
  const renameBlock = useCallback(async (key: string, name: string) => guard(async () => {
    if (!entryId) return;
    await api(`/api/entries/${encodeURIComponent(entryId)}/blocks/${encodeURIComponent(key)}`, {
      method: 'PATCH', body: { name },
    });
  })(), [entryId, guard]);

  /**
   * 任务 #89：画布上新建一个块。
   *
   * 顺序要紧（踩过的坑）：
   *   1. 先拿到服务端生成的 key（不许自己造 hash）；
   *   2. **先把位置写进 layout**（saveLayout 会置 pendingRef，落盘走既有那条节流路）；
   *   3. 再让服务端那份 canvas 回来。
   * 反了就=new 节点会先落在自动排版的位置上，再跳到点击点。
   *
   * 第 3 步放后台：结构树晚一点回来没关系，编辑器一个 RTT 就能打字
   * （NX-PG 是 0 延迟，这里多等的是本机的一个回程）。
   */
  const createNode = useCallback(async (pos: { x: number; y: number }) => {
    const key = await createBlock(NEW_NODE_PLACEHOLDER);
    if (!key) return undefined;
    saveLayout({
      ...layoutRef.current,
      positions: { ...layoutRef.current.positions, [key]: { x: pos.x, y: pos.y } },
    });
    reloadRef.current();
    return key;
  }, [createBlock, saveLayout]);

  /** 就地改名提交：标题写回块，画布节点与块标题同源（#87 的一一对应不破）。 */
  const renameNode = useCallback((key: string, name: string) => {
    void (async () => {
      await renameBlock(key, name);
      reloadRef.current();
    })();
  }, [renameBlock]);

  /**
   * 任务 #90：画布上删块——切线删除 / 右键菜单「删除块」/ Delete 键都走这一条。
   *
   * 走的是**既有** `DELETE /api/entries/:ref/blocks/:key` 链路，不新写删除接口。
   * 语义（服务端定的，报告里写清楚了）：
   *   · 字段块 → **归档**（archived），值仍保留，可用 `entry block-restore` 找回；
   *   · 容器块 → **子块提升一层**（promoted），容器自己没了。
   * 画布删除**没有二次确认**（与 NX-PG 的 ControllerCutting 一致：切完就没了）。
   */
  const deleteNodes = useCallback(async (keys: string[]) => {
    if (!entryId || !keys.length) return;
    await guard(async () => {
      for (const key of keys) {
        await api(`/api/entries/${encodeURIComponent(entryId)}/blocks/${encodeURIComponent(key)}`, {
          method: 'DELETE',
        });
      }
    })();
    // 布局：这些块的位置与挂在它们身上的连线一起去掉（服务端下一次 PATCH 也会剪悬空线）。
    const dead = new Set(keys);
    const keep = new Set([...liveKeys].filter((k) => !dead.has(k)));
    const next = pruneCanvasLinks(layoutRef.current, keep);
    if (next.links.length !== layoutRef.current.links.length
      || Object.keys(next.positions).length !== Object.keys(layoutRef.current.positions).length) {
      saveLayout(next);
    }
    reloadRef.current();
  }, [entryId, guard, liveKeys, saveLayout]);

  if (!detail && !draft) {
    return <div className="pad muted">选中一条条目后显示画布</div>;
  }

  return (
    <div className="canvas-view">
      <CanvasStage
        key={entryId}
        structure={structure}
        layout={layout}
        selectedKey={selectedKey}
        onCommitLayout={saveLayout}
        onSelect={onSelect}
        onOpenBlock={onOpenBlock}
        onAddLink={addLink}
        onRemoveLink={removeLink}
        onCreateNode={createNode}
        onRenameNode={renameNode}
        onDeleteNodes={(keys) => { void deleteNodes(keys); }}
        toolbarExtra={(
          <ViewModeSegment
            value={viewMode}
            onChange={onSetViewMode}
            label="呈现方式（画布）"
          />
        )}
      />
    </div>
  );
}
