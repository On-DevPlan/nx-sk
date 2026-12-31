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
  addCanvasLink, parseCanvasLayout, removeCanvasLink,
} from '../../../../shared/canvasLayout.ts';
import CanvasStage from './CanvasStage.tsx';
import type { Draft, EntryDetail } from './viewTypes.ts';

export interface CanvasViewProps {
  detail: EntryDetail | null;
  draft: Draft | null;
  structure: BlockView[];
  /** 当前块视图选中/定位的块 key，双向同步。 */
  selectedKey: string;
  onSelect: (key: string) => void;
  /** 画布改完布局后写回（不重读整条，避免冲掉草稿）。 */
  onLayoutSaved: (canvas: CanvasLayout) => void;
  /** 双击节点回到块视图并定位到该块。 */
  onOpenBlock: (key: string) => void;
}

export default function EntryCanvasView({
  detail, draft, structure, selectedKey, onSelect, onLayoutSaved, onOpenBlock,
}: CanvasViewProps) {
  const { toast } = useStore();
  const entryId = detail?.id || draft?.id || '';
  const [layout, setLayout] = useState<CanvasLayout>(() => parseCanvasLayout(detail?.canvas));
  // 拖动期间只改本地 ref 与 canvas，松手后节流写一次后端；未落盘前切条目/切视图先 flush。
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const pendingRef = useRef<CanvasLayout | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryRef = useRef(entryId);

  // 切条目：从服务端下发的 canvas 还原（节点坐标、链接、摄像机）。
  useEffect(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    pendingRef.current = null;
    setLayout(parseCanvasLayout(detail?.canvas));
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
      />
    </div>
  );
}
