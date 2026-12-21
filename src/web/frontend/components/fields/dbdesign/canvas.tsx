// dbdesign 画布：表卡片 + 外键连线 + 拖动 / 缩放。
//
// 三条纪律：
//   · **坐标住在值里**：拖动结束写回 table.x / table.y，AI 打开看到的是同一张图；
//   · **关系由列上的 ref 派生**：连线不单独存，删表/删列时由 ops 把悬空引用摘掉；
//   · 画布只负责「画 + 手势」，改数据一律调 ops 的纯函数（拖完才提交，拖的过程不写值）。
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { dbDesignProblems } from '../../../../../shared/fields/dbdesign/index.ts';
import type { DbDesignColumn, DbDesignDoc, DbDesignTable } from '../../../../../shared/fields/types.ts';
import { COL_ROW_H, TABLE_HEAD_H, TABLE_W, moveTable, tableHeight } from './ops.ts';

export type Selection =
  | { kind: 'table'; tableId: string }
  | { kind: 'column'; tableId: string; columnId: string }
  | null;

interface CanvasProps {
  doc: DbDesignDoc;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onChange: (doc: DbDesignDoc) => void;
  /** 列被点中时进入「连线」模式：再点目标列 = 建外键（见 Canvas 内的 linking）。 */
  linking: { columnId: string } | null;
  onLink: (sourceColumnId: string, targetColumnId: string) => void;
  onCancelLink: () => void;
}

interface DragState {
  tableId: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.6;
/** 连线层的画布尺寸：SVG 的 0×0 在浏览器里画不出路径（即使 overflow: visible），
 *  所以给一个足够大的固定边长（表坐标都在这个范围内；超过也一样画，overflow 仍是 visible）。 */
const EDGE_CANVAS = 8000;

/** 列在画布上的锚点：左右缘（横向连线）与上下缘（纵向连线）。 */
function anchorRightOf(table: DbDesignTable, columnId: string): { x: number; y: number } | null {
  const at = table.columns.findIndex((c) => c.id === columnId);
  if (at < 0) return null;
  return { x: table.x + TABLE_W, y: table.y + TABLE_HEAD_H + at * COL_ROW_H + COL_ROW_H / 2 };
}

function anchorLeftOf(table: DbDesignTable, columnId: string): { x: number; y: number } | null {
  const at = table.columns.findIndex((c) => c.id === columnId);
  if (at < 0) return null;
  return { x: table.x, y: table.y + TABLE_HEAD_H + at * COL_ROW_H + COL_ROW_H / 2 };
}

function anchorTopOf(table: DbDesignTable, columnId: string): { x: number; y: number } | null {
  const at = table.columns.findIndex((c) => c.id === columnId);
  if (at < 0) return null;
  return { x: table.x + TABLE_W / 2, y: table.y };
}

function anchorBottomOf(table: DbDesignTable, columnId: string): { x: number; y: number } | null {
  const at = table.columns.findIndex((c) => c.id === columnId);
  if (at < 0) return null;
  return { x: table.x + TABLE_W / 2, y: table.y + tableHeight(table) };
}

/**
 * 连线方向：两表在水平方向错开 → 左右缘连（贝塞尔横向出发）；
 * 上下叠在同一列 → 上下缘连（贝塞尔纵向出发）——否则会出现绕到别的表背后的长弧。
 */
function routeEdge(from: DbDesignTable, fromCol: string, to: DbDesignTable, toCol: string) {
  const overlapX = from.x < to.x + TABLE_W && to.x < from.x + TABLE_W;
  if (overlapX) {
    const down = to.y >= from.y;
    return {
      kind: 'v' as const, down,
      from: down ? anchorBottomOf(from, fromCol) : anchorTopOf(from, fromCol),
      to: down ? anchorTopOf(to, toCol) : anchorBottomOf(to, toCol),
    };
  }
  const rightward = to.x >= from.x;
  return {
    kind: 'h' as const, rightward,
    from: rightward ? anchorRightOf(from, fromCol) : anchorLeftOf(from, fromCol),
    to: rightward ? anchorLeftOf(to, toCol) : anchorRightOf(to, toCol),
  };
}

function edgePath(route: ReturnType<typeof routeEdge>): string | null {
  if (!route.from || !route.to) return null;
  const { from, to } = route;
  if (route.kind === 'h') {
    const dx = Math.max(40, Math.abs(to.x - from.x) * 0.45);
    const c1 = from.x + (route.rightward ? dx : -dx);
    const c2 = to.x - (route.rightward ? dx : -dx);
    return `M ${from.x} ${from.y} C ${c1} ${from.y}, ${c2} ${to.y}, ${to.x} ${to.y}`;
  }
  const dy = Math.max(30, Math.abs(to.y - from.y) * 0.45);
  const c1 = from.y + (route.down ? dy : -dy);
  const c2 = to.y - (route.down ? dy : -dy);
  return `M ${from.x} ${from.y} C ${from.x} ${c1}, ${to.x} ${c2}, ${to.x} ${to.y}`;
}

export function DbCanvas({ doc, selection, onSelect, onChange, linking, onLink, onCancelLink }: CanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<DragState | null>(null);
  const panRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // preview 的镜像：pointerup 里要读最新值（闭包里的 preview 是旧的）。
  const previewRef = useRef<{ x: number; y: number } | null>(null);
  previewRef.current = preview;

  const problems = dbDesignProblems(doc);
  const badRefs = new Set(problems.filter((p) => p.kind === 'bad-ref' && p.columnId).map((p) => p.columnId));

  // 拖表：指针移动只更新 preview（不写值），松手才提交一次。
  const onTablePointerDown = (table: DbDesignTable) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect({ kind: 'table', tableId: table.id });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      tableId: table.id, startX: e.clientX, startY: e.clientY,
      originX: table.x, originY: table.y, moved: false,
    };
    setPreview({ x: table.x, y: table.y });
    setDragging(table.id);
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (d) {
        const dx = (e.clientX - d.startX) / zoom;
        const dy = (e.clientY - d.startY) / zoom;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) d.moved = true;
        setPreview({ x: Math.max(0, d.originX + dx), y: Math.max(0, d.originY + dy) });
        return;
      }
      const p = panRef.current;
      if (p) setPan({ x: p.ox + (e.clientX - p.x), y: p.oy + (e.clientY - p.y) });
    };
    const up = () => {
      const d = dragRef.current;
      if (d) {
        const at = previewRef.current;
        dragRef.current = null;
        setDragging(null);
        setPreview(null);
        if (d.moved && at) onChange(moveTable(doc, d.tableId, at.x, at.y));
      }
      panRef.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [doc, zoom, onChange]);

  const onCanvasPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    // 点空白：清选择、退出连线模式，并开始平移。
    onSelect(null);
    if (linking) onCancelLink();
    panRef.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y };
  };

  // 滚轮缩放：挂在原生监听上（React 的 onWheel 在根节点是 passive，preventDefault 会被忽略，
  // 页面会跟着滚）。Ctrl/⌘ + 滚轮 = 缩放，以指针位置为锚点；普通滚轮交给外层滚动。
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setZoom((z) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z - e.deltaY * 0.0015) * 100) / 100));
        if (next === z) return z;
        // 让指针下的那个画布点保持不动：pan' = p - (p - pan) * next / z
        setPan((prev) => ({
          x: px - ((px - prev.x) * next) / z,
          y: py - ((py - prev.y) * next) / z,
        }));
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const fit = () => {
    const wrap = wrapRef.current;
    if (!wrap || !doc.tables.length) { setZoom(1); setPan({ x: 0, y: 0 }); return; }
    const minX = Math.min(...doc.tables.map((t) => t.x));
    const minY = Math.min(...doc.tables.map((t) => t.y));
    const maxX = Math.max(...doc.tables.map((t) => t.x + TABLE_W));
    const maxY = Math.max(...doc.tables.map((t) => t.y + tableHeight(t)));
    const w = wrap.clientWidth - 40;
    const h = wrap.clientHeight - 40;
    const next = Math.min(1.2, Math.max(MIN_ZOOM, Math.min(w / Math.max(1, maxX - minX), h / Math.max(1, maxY - minY))));
    setZoom(Math.round(next * 100) / 100);
    setPan({ x: 20 - minX * next, y: 20 - minY * next });
  };

  const tableById = new Map(doc.tables.map((t) => [t.id, t]));
  const edges = doc.tables.flatMap((t) => t.columns
    .filter((c) => c.ref && tableById.has(c.ref.table))
    .map((c) => {
      const target = tableById.get(c.ref!.table)!;
      const d = edgePath(routeEdge(t, c.id, target, c.ref!.column));
      if (!d) return null;
      return { key: `${t.id}:${c.id}`, d, bad: badRefs.has(c.id) };
    })
    .filter((x): x is { key: string; d: string; bad: boolean } => x !== null));

  const previewOf = (t: DbDesignTable) => (dragging === t.id && preview ? preview : { x: t.x, y: t.y });

  return (
    <div className="dbd-canvas-wrap" ref={wrapRef}>
      <div
        className="dbd-canvas"
        onPointerDown={onCanvasPointerDown}
        style={{ backgroundPosition: `${pan.x}px ${pan.y}px`, backgroundSize: `${20 * zoom}px ${20 * zoom}px` }}
      >
        <div className="dbd-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          <svg className="dbd-edges" width={EDGE_CANVAS} height={EDGE_CANVAS}>
            {edges.map((e) => (
              <path
                key={e.key}
                d={e.d}
                className={`dbd-edge${e.bad ? ' bad' : ''}`}
                markerEnd="url(#dbd-arrow)"
              />
            ))}
            <defs>
              <marker id="dbd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className="dbd-arrow-head" />
              </marker>
            </defs>
          </svg>
          {doc.tables.map((t) => {
            const pos = previewOf(t);
            const selected = selection?.kind === 'table' && selection.tableId === t.id;
            return (
              <div
                key={t.id}
                className={`dbd-table${selected ? ' selected' : ''}${dragging === t.id ? ' dragging' : ''}`}
                style={{ left: pos.x, top: pos.y, width: TABLE_W }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className="dbd-table-head"
                  onPointerDown={onTablePointerDown(t)}
                  title="拖动这张表；点一下选中后在右侧改表名 / 加列 / 写评论"
                >
                  <span className="dbd-table-name">{t.name}</span>
                  {doc.notes.some((n) => n.tableId === t.id) ? (
                    <span className="dbd-table-note" title={`${doc.notes.filter((n) => n.tableId === t.id).length} 条评论`}>{doc.notes.filter((n) => n.tableId === t.id).length} 条评论</span>
                  ) : null}
                  <span className="dbd-table-count">{t.columns.length}</span>
                </div>
                <div className="dbd-table-body">
                  {t.columns.length === 0 ? <div className="dbd-empty-cols">还没有列</div> : null}
                  {t.columns.map((c) => (
                    <ColumnRow
                      key={c.id}
                      column={c}
                      doc={doc}
                      selected={selection?.kind === 'column' && selection.columnId === c.id}
                      linking={!!linking}
                      onPick={() => {
                        if (linking && linking.columnId !== c.id) { onLink(linking.columnId, c.id); return; }
                        onSelect({ kind: 'column', tableId: t.id, columnId: c.id });
                      }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="dbd-zoom">
        <button type="button" className="btn small ghost" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.1) * 100) / 100))} title="缩小">−</button>
        <span className="dbd-zoom-val">{Math.round(zoom * 100)}%</span>
        <button type="button" className="btn small ghost" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.1) * 100) / 100))} title="放大">+</button>
        <button type="button" className="btn small ghost" onClick={fit} title="适应画布">适应</button>
      </div>
      {linking ? (
        <div className="dbd-linking">
          正在连线：点另一张表的某一列建立外键
          <button type="button" className="btn small ghost" onClick={onCancelLink}>取消</button>
        </div>
      ) : null}
    </div>
  );
}

function ColumnRow({ column, doc, selected, linking, onPick }: {
  column: DbDesignColumn;
  doc: DbDesignDoc;
  selected: boolean;
  linking: boolean;
  onPick: () => void;
}) {
  const target = column.ref ? doc.tables.find((t) => t.id === column.ref!.table) : null;
  const targetCol = target?.columns.find((c) => c.id === column.ref!.column);
  return (
    <button
      type="button"
      className={`dbd-col${selected ? ' selected' : ''}${column.ref ? ' fk' : ''}${linking ? ' linkable' : ''}`}
      onClick={onPick}
      title={column.ref ? `外键 → ${target?.name || column.ref.table}.${targetCol?.name || column.ref.column}` : '点一下选中（右侧改类型 / 加外键 / 写评论）'}
    >
      <span className={`dbd-col-key${column.pk ? ' pk' : ''}`} aria-hidden>{column.pk ? 'PK' : column.ref ? 'FK' : ''}</span>
      <span className="dbd-col-name">{column.name}</span>
      <span className="dbd-col-type">{column.type}</span>
      {doc.notes.some((n) => n.columnId === column.id) ? <span className="dbd-col-comment" title={`${doc.notes.filter((n) => n.columnId === column.id).length} 条评论`}>评论</span> : null}
      {column.nullable === false ? <span className="dbd-col-flag" title="NOT NULL">*</span> : null}
      {column.comment ? <span className="dbd-col-dot" title={column.comment} /> : null}
    </button>
  );
}
