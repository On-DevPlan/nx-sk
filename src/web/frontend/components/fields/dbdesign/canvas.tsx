// dbdesign 画布（任务 #137 重写）：**React Flow** 上的 ERD。
//
// 为什么换掉手写画布：上一版自己实现拖动 / 缩放 / 连线，效果浅（用户第 3 轮反馈）。
// 现在用 `@xyflow/react`（drawDB 与 ChartDB 同层依赖里最标准的画布库，MIT）：
// 节点拖动、视口平移缩放、按列的连接点（Handle）、连线路由、框选、键盘可达性都由它兜住；
// 我们只写「表卡片长什么样」与「外键怎么落到值里」。
//
// 三条纪律（与上一版一致，只是换了实现）：
//   · **坐标住在值里**：拖动结束（onNodeDragStop）把位置写回 table.x / table.y；
//   · **关系由列上的 ref 派生**：连线不单独存，边 id 就是 `源列 → 目标列`；
//   · **画布只负责「画 + 手势」**：改数据一律调 ops 的纯函数。
//
// 列行的连接点由 React Flow 按 Position 放在行缘（父级是行，左右各两个：source / target），
// 行高与表头高来自 shared/fields/dbdesign/layout.ts —— 与服务端自动布局、命中区域同一份。
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Background, BackgroundVariant, BaseEdge, Controls, Handle, MarkerType, Position, ReactFlow,
  ReactFlowProvider, getBezierPath, useReactFlow, useViewport,
} from '@xyflow/react';
import type { Connection, Edge, EdgeProps, Node, NodeProps, OnConnect } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { dbDesignProblems } from '../../../../../shared/fields/dbdesign/index.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { COL_ROW_H, TABLE_W, tableHeight } from '../../../../../shared/fields/dbdesign/layout.ts';
import type { DbDesignColumn, DbDesignDoc, DbDesignTable } from '../../../../../shared/fields/types.ts';
import { moveTable } from './ops.ts';

export type Selection =
  | { kind: 'table'; tableId: string }
  | { kind: 'column'; tableId: string; columnId: string }
  | null;

interface CanvasProps {
  doc: DbDesignDoc;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onChange: (doc: DbDesignDoc) => void;
  /** 由检查器发起「给这一列加外键」：画布进入连线提示态，点目标列的连接点即建键。 */
  linking: { columnId: string } | null;
  onLink: (sourceColumnId: string, targetColumnId: string) => void;
  onCancelLink: () => void;
}

interface TableNodeData extends Record<string, unknown> {
  table: DbDesignTable;
  notesByColumn: Map<string, number>;
  notesOnTable: number;
  aiByColumn: Map<string, number>;
  aiOnTable: number;
  badColumns: Set<string>;
  selectedColumnId: string | null;
  tableSelected: boolean;
  linking: boolean;
  onPickColumn: (table: DbDesignTable, column: DbDesignColumn) => void;
  onPickTable: (table: DbDesignTable) => void;
}

type TableNode = Node<TableNodeData, 'dbTable'>;

function TableCard({ data }: NodeProps<TableNode>) {
  const {
    table, notesByColumn, notesOnTable, aiByColumn, aiOnTable, badColumns, selectedColumnId, tableSelected,
    linking, onPickColumn, onPickTable,
  } = data;
  // 选中写在 **click** 而不是 pointerdown：React Flow 的 Pane 在 pointerdown 之后还会补一个
  // click（目标已是 pane），走 onClick 才能让「先选中、后被 pane 的 click 清掉」不发生。
  // 拖动由 React Flow 自己的拖拽逻辑接管（表头是 dragHandle 之外的区域也一样能拖）。
  return (
    <div className={`dbd-table${tableSelected ? ' selected' : ''}${linking ? ' linking' : ''}`} style={{ width: TABLE_W, height: tableHeight(table) }}>
      <div
        className="dbd-table-head"
        onClick={() => onPickTable(table)}
        title="拖动这张表；点一下选中后在右侧改表名 / 加列 / 写评论"
      >
        <span className="dbd-table-grip" aria-hidden title="拖动表头挪位置"><Icon name="grip" size="sm" /></span>
        <span className="dbd-table-name">{table.name}</span>
        {notesOnTable ? <span className="dbd-table-note" title={`${notesOnTable} 条用户评论`}>{notesOnTable} 条评论</span> : null}
        {aiOnTable ? <span className="dbd-table-ai" title={`${aiOnTable} 条 AI 评论`}>AI {aiOnTable}</span> : null}
        <span className="dbd-table-count">{table.columns.length}</span>
      </div>
      <div className="dbd-table-body">
        {table.columns.length === 0 ? <div className="dbd-empty-cols">还没有列</div> : null}
        {table.columns.map((c) => (
          <div
            key={c.id}
            className={`dbd-col${selectedColumnId === c.id ? ' selected' : ''}${c.ref ? ' fk' : ''}${badColumns.has(c.id) ? ' bad' : ''}`}
            style={{ height: COL_ROW_H }}
            role="button"
            tabIndex={0}
            onClick={() => onPickColumn(table, c)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPickColumn(table, c); } }}
            title={c.ref ? '外键列；点一下选中，右侧可改类型 / 解除外键 / 写评论' : '点一下选中（右侧改类型 / 加外键 / 写评论）'}
          >
            <span className={`dbd-col-key${c.pk ? ' pk' : ''}`} aria-hidden>{c.pk ? 'PK' : c.ref ? 'FK' : ''}</span>
            <span className="dbd-col-name">{c.name}</span>
            <span className="dbd-col-type">{c.type}</span>
            {notesByColumn.get(c.id) ? (
              <span className="dbd-col-comment" title={`${notesByColumn.get(c.id)} 条用户评论`}>评论</span>
            ) : null}
            {aiByColumn.get(c.id) ? (
              <span className="dbd-col-ai" title={`${aiByColumn.get(c.id)} 条 AI 评论`}>AI</span>
            ) : null}
            {c.nullable === false ? <span className="dbd-col-flag" title="NOT NULL">*</span> : null}
            {c.comment ? <span className="dbd-col-dot" title={c.comment} /> : null}
            {/* 连接点：每列**两侧都有** source / target。
                只放「右出发 / 左落点」的话，外键指向左边的表时线会绕过整张画布（真实踩到）。
                实际用哪一侧由边的构建逻辑按两张表的相对位置挑（见 CanvasInner 的 edges）。 */}
            <Handle type="source" position={Position.Right} id={handleId('sR', c.id)} className="dbd-handle dbd-handle-out" isConnectable />
            <Handle type="source" position={Position.Left} id={handleId('sL', c.id)} className="dbd-handle dbd-handle-out" isConnectable />
            <Handle type="target" position={Position.Left} id={handleId('tL', c.id)} className="dbd-handle dbd-handle-in" isConnectable />
            <Handle type="target" position={Position.Right} id={handleId('tR', c.id)} className="dbd-handle dbd-handle-in" isConnectable />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 连接点 id：`<种类><侧>:<列 id>`，种类 s=source / t=target，侧 L/R。 */
function handleId(kind: 'sL' | 'sR' | 'tL' | 'tR', columnId: string): string {
  return `${kind}:${columnId}`;
}

/** 从连接点 id 里取列 id（`sR:t1.c2` → `t1.c2`）。 */
function columnOfHandle(id: string | null | undefined): string {
  const s = String(id ?? '');
  const at = s.indexOf(':');
  return at < 0 ? '' : s.slice(at + 1);
}

/** 外键连线：贝塞尔 + 箭头；坏引用（目标列不存在）画成红色虚线。 */
function ForeignKeyEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data }: EdgeProps) {
  const bad = data?.bad === true;
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, curvature: 0.4 });
  return <BaseEdge path={path} markerEnd={markerEnd} className={`dbd-edge${bad ? ' bad' : ''}`} />;
}

const NODE_TYPES = { dbTable: TableCard };
const EDGE_TYPES = { fk: ForeignKeyEdge };

const SNAP = [20, 20] as [number, number];

function CanvasInner({ doc, selection, onSelect, onChange, linking, onLink, onCancelLink }: CanvasProps) {
  const flow = useReactFlow();
  // 缩放百分比跟着视口走（`getZoom()` 是一次性读取，不会触发重渲染）。
  const { zoom } = useViewport();
  const problems = useMemo(() => dbDesignProblems(doc), [doc]);
  const badRefs = useMemo(
    () => new Set(problems.filter((p) => p.kind === 'bad-ref' && p.columnId).map((p) => String(p.columnId))),
    [problems],
  );

  const pickColumn = useCallback((table: DbDesignTable, column: DbDesignColumn) => {
    if (linking && linking.columnId !== column.id) { onLink(linking.columnId, column.id); return; }
    onSelect({ kind: 'column', tableId: table.id, columnId: column.id });
  }, [linking, onLink, onSelect]);

  const pickTable = useCallback((table: DbDesignTable) => {
    onSelect({ kind: 'table', tableId: table.id });
  }, [onSelect]);

  const nodes = useMemo<TableNode[]>(() => doc.tables.map((t) => ({
    id: t.id,
    type: 'dbTable',
    position: { x: t.x, y: t.y },
    selected: selection?.kind === 'table' && selection.tableId === t.id,
    data: {
      table: t,
      notesByColumn: new Map(doc.notes.filter((n) => n.tableId === t.id && n.columnId)
        .map((n) => [n.columnId as string, doc.notes.filter((x) => x.columnId === n.columnId).length])),
      notesOnTable: doc.notes.filter((n) => n.tableId === t.id).length,
      aiByColumn: new Map(doc.aiNotes.filter((n) => n.tableId === t.id && n.columnId)
        .map((n) => [n.columnId as string, doc.aiNotes.filter((x) => x.columnId === n.columnId).length])),
      aiOnTable: doc.aiNotes.filter((n) => n.tableId === t.id).length,
      badColumns: badRefs,
      selectedColumnId: selection?.kind === 'column' && selection.tableId === t.id ? selection.columnId : null,
      tableSelected: selection?.kind === 'table' && selection.tableId === t.id,
      linking: !!linking,
      onPickColumn: pickColumn,
      onPickTable: pickTable,
    },
  })), [doc, selection, badRefs, linking, pickColumn, pickTable]);

  const edges = useMemo<Edge[]>(() => {
    const byId = new Map(doc.tables.map((t) => [t.id, t]));
    const out: Edge[] = [];
    for (const t of doc.tables) {
      for (const c of t.columns) {
        if (!c.ref || !byId.has(c.ref.table)) continue;
        const target = byId.get(c.ref.table)!;
        // 出口侧按目标表在左还是右来挑：目标在右 → 从右缘出发、落到左缘；
        // 目标在左 → 从左缘出发、落到右缘。否则线会绕过整张画布（真实踩到）。
        const targetIsRight = target.x + TABLE_W / 2 >= t.x + TABLE_W / 2;
        out.push({
          id: `${c.id}->${c.ref.column}`,
          type: 'fk',
          source: t.id,
          sourceHandle: handleId(targetIsRight ? 'sR' : 'sL', c.id),
          target: c.ref.table,
          targetHandle: handleId(targetIsRight ? 'tL' : 'tR', c.ref.column),
          data: { bad: badRefs.has(c.id) },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: badRefs.has(c.id) ? 'var(--danger)' : 'var(--accent)',
          },
        });
      }
    }
    return out;
  }, [doc, badRefs]);

  // 拖动结束才写值：拖的过程由 React Flow 自己动，值只在松手时提交一次。
  const onNodeDragStop = useCallback((_e: unknown, node: Node) => {
    const table = doc.tables.find((t) => t.id === node.id);
    if (!table) return;
    if (table.x === node.position.x && table.y === node.position.y) return;
    onChange(moveTable(doc, node.id, node.position.x, node.position.y));
  }, [doc, onChange]);

  // 拖连接点建外键：源列 → 目标列。同一张表内不建（自引用要另开一条列，见 ops.linkColumns）。
  const onConnect = useCallback<OnConnect>((conn: Connection) => {
    const from = columnOfHandle(conn.sourceHandle);
    const to = columnOfHandle(conn.targetHandle);
    if (!from || !to || conn.source === conn.target) return;
    onLink(from, to);
  }, [onLink]);

  // 打开 / 切表后把整张图放进视口（只在第一次有表时做，之后保持用户自己的视口）。
  // 上限 1：自动布局排出的图往往比视口窄，fitView 会放大到 1.5 倍反而看不清全貌。
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !doc.tables.length) return;
    fitted.current = true;
    setTimeout(() => { void flow.fitView({ padding: 0.12, maxZoom: 1 }); }, 30);
  }, [doc.tables.length, flow]);

  const fit = useCallback(() => {
    if (doc.tables.length) void flow.fitView({ padding: 0.12, maxZoom: 1, duration: 200 });
  }, [doc.tables.length, flow]);

  return (
    <div className={`dbd-canvas-wrap${linking ? ' linking' : ''}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onPaneClick={() => { onSelect(null); if (linking) onCancelLink(); }}
        onNodeClick={() => { if (linking) onCancelLink(); }}
        fitView={false}
        minZoom={0.3}
        maxZoom={1.8}
        snapToGrid
        snapGrid={SNAP}
        // Ctrl/⌘ + 滚轮缩放（与上一版一致）：普通滚轮交给外层页面，避免在 Peek 里误缩放。
        zoomOnScroll={false}
        zoomActivationKeyCode="Control"
        panOnScroll={false}
        zoomOnDoubleClick={false}
        panOnDrag={[0, 1, 2]}
        selectionOnDrag={false}
        nodesConnectable
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        className="dbd-flow"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="rgba(55, 53, 47, .18)" />
        <Controls showInteractive={false} fitViewOptions={{ padding: 0.15 }} className="dbd-flow-controls" />
      </ReactFlow>
      <div className="dbd-zoom">
        <button type="button" className="btn small ghost" onClick={() => void flow.zoomOut({ duration: 120 })} title="缩小">−</button>
        <span className="dbd-zoom-val">{Math.round(zoom * 100)}%</span>
        <button type="button" className="btn small ghost" onClick={() => void flow.zoomIn({ duration: 120 })} title="放大">+</button>
        <button type="button" className="btn small ghost" onClick={fit} title="适应画布">适应</button>
      </div>
      {linking ? (
        <div className="dbd-linking">
          正在连线：点另一张表某一列的连接点建立外键
          <button type="button" className="btn small ghost" onClick={onCancelLink}>取消</button>
        </div>
      ) : null}
    </div>
  );
}

export function DbCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
