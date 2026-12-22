// dbdesign 表 / 列编辑（任务 #144）：检查器主视图的两个列表。
// 列表口径：filter + 行内图标操作 + 拖拽手柄 + 末行「＋ 添加」；删除给撤回，不弹确认。
import {
  DBDESIGN_DIALECTS, DIALECT_LABELS,
} from '../../../../../../shared/fields/dbdesign/index.ts';
import type {
  DbDesignColumn, DbDesignDoc, DbDesignTable,
} from '../../../../../../shared/fields/types.ts';
import { Icon } from '../../../../asset/icon/index.tsx';
import { AutoTextarea } from '../../../ui/autoTextarea.tsx';
import { useStore } from '../../../../store.tsx';
import type { Selection } from '../canvas.tsx';import {
  addColumn, patchColumn, patchTable, removeColumn, removeTable,
  reorderColumns, setDialect, setTitle,
} from '../ops.ts';
import { Grip, IconAct, useDragReorder, useFilter } from './shared.tsx';

interface TableProps {
  doc: DbDesignDoc;
  table: DbDesignTable;
  onChange: (doc: DbDesignDoc) => void;
  onSelect: (sel: Selection) => void;
  /** 本轮删除的回收（给 toast 撤回 + 回收箱地址用）。 */
  onTrash: (label: string, before: DbDesignDoc, after: DbDesignDoc) => void;
}

export function TableSection({ doc, table, onChange, onSelect, onTrash }: TableProps) {
  const colFilter = useFilter(table.columns, (c) => `${c.name} ${c.type}`);
  const reorder = useDragReorder((from, to) => onChange(reorderColumns(doc, table.id, colFilter.indices[from], colFilter.indices[to])));

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>表</strong>
        <IconAct name="trash" label="删除表（可撤回）" onClick={() => {
          const before = doc;
          const after = removeTable(doc, table.id);
          onChange(after);
          onTrash(`表「${table.name}」`, before, after);
          onSelect(null);
        }} />
      </div>
      <label className="dbd-field">
        <span>表名</span>
        <input className="input" value={table.name} onChange={(e) => onChange(patchTable(doc, table.id, { name: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>表注释</span>
        <AutoTextarea
          className="input dbd-comment-input"
          value={table.comment || ''}
          placeholder="这张表是干什么的（会导出成表注释）"
          minRows={1}
          onChange={(v: string) => onChange(patchTable(doc, table.id, { comment: v }))}
        />
      </label>
      <div className="dbd-list-head">列 <span className="dbd-muted">{table.columns.length} 列</span></div>
      {colFilter.filter}
      <div className="dbd-col-list dbd-list">
        {colFilter.filtered.map((c, i) => (
          <div
            key={c.id}
            className={`dbd-col-row${reorder.dragProps(i).className}`}
            draggable={reorder.dragProps(i).draggable}
            onDragStart={reorder.dragProps(i).onDragStart}
            onDragOver={reorder.dragProps(i).onDragOver}
            onDragEnd={reorder.dragProps(i).onDragEnd}
            onDrop={reorder.dragProps(i).onDrop}
          >
            <Grip />
            <button
              type="button"
              className="dbd-col-pick"
              onClick={() => onSelect({ kind: 'column', tableId: table.id, columnId: c.id })}
              title={`选中 ${c.name}`}
            >
              <span>{c.name}</span>
              <small>{c.type}</small>
            </button>
            <IconAct name="trash" label="删除列（可撤回）" onClick={() => {
              const before = doc;
              const after = removeColumn(doc, c.id);
              onChange(after);
              onTrash(`列「${c.name}」`, before, after);
              onSelect({ kind: 'table', tableId: table.id });
            }} />
          </div>
        ))}
        {/* 列表最后一个元素：加一列 */}
        <button
          type="button"
          className="dbd-list-add"
          onClick={() => { const res = addColumn(doc, table.id); if (res) { onChange(res.doc); onSelect({ kind: 'column', tableId: table.id, columnId: res.column.id }); } }}
        >
          <Icon name="plus" size="sm" />加一列
        </button>
      </div>
    </div>
  );
}

/** 选中列的属性：删除 / 外键 / 类型 / 约束（低频的复合唯一在设置视图里）。 */
export function ColumnSection({ doc, column, onChange, onStartLink, onTrash, onClear }: {
  doc: DbDesignDoc;
  column: DbDesignColumn;
  onChange: (doc: DbDesignDoc) => void;
  onStartLink: (columnId: string) => void;
  onTrash: (label: string, before: DbDesignDoc, after: DbDesignDoc) => void;
  onClear: () => void;
}) {
  const { toast } = useStore();
  const target = column.ref ? doc.tables.find((t) => t.id === column.ref!.table) : null;
  const targetCol = target?.columns.find((c) => c.id === column.ref!.column);
  const FK_ACTIONS = ['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION'];

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>列</strong>
        <IconAct name="trash" label="删除列（可撤回）" onClick={() => {
          const before = doc;
          const after = removeColumn(doc, column.id);
          onChange(after);
          onTrash(`列「${column.name}」`, before, after);
          onClear();
        }} />
      </div>
      <label className="dbd-field">
        <span>列名</span>
        <input className="input" value={column.name} onChange={(e) => onChange(patchColumn(doc, column.id, { name: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>类型</span>
        <input className="input" value={column.type} onChange={(e) => onChange(patchColumn(doc, column.id, { type: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>默认值</span>
        <input className="input" value={column.default || ''} placeholder="如 now() / 0"
          onChange={(e) => onChange(patchColumn(doc, column.id, { default: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>列注释</span>
        <AutoTextarea
          className="input dbd-comment-input"
          value={column.comment || ''}
          placeholder="这一列是什么（会导出成列注释）"
          minRows={1}
          onChange={(v: string) => onChange(patchColumn(doc, column.id, { comment: v }))}
        />
      </label>
      <div className="dbd-flags">
        <label><input type="checkbox" checked={!!column.pk} onChange={(e) => onChange(patchColumn(doc, column.id, { pk: e.target.checked }))} /> 主键</label>
        <label><input type="checkbox" checked={column.nullable === false} onChange={(e) => onChange(patchColumn(doc, column.id, { nullable: !e.target.checked }))} /> 非空</label>
        <label><input type="checkbox" checked={!!column.unique} onChange={(e) => onChange(patchColumn(doc, column.id, { unique: e.target.checked }))} /> 唯一</label>
      </div>
      <div className="dbd-insp-actions">
        {column.ref ? (
          <>
            <span className="dbd-fk-tag">外键 → {target?.name || column.ref.table}.{targetCol?.name || column.ref.column}</span>
            <IconAct name="x" label="解除外键" onClick={() => {
              onChange(patchColumn(doc, column.id, { ref: undefined }));
              toast('已解除外键');
            }} />
          </>
        ) : (
          <button type="button" className="btn small" onClick={() => onStartLink(column.id)}>加外键</button>
        )}
      </div>
      {column.ref ? (
        <div className="dbd-fk-actions">
          <label className="dbd-field">
            <span>ON DELETE</span>
            <select className="input" value={column.ref.onDelete || ''}
              onChange={(e) => onChange(patchColumn(doc, column.id, {
                ref: { ...column.ref!, ...(e.target.value ? { onDelete: e.target.value } : { onDelete: undefined }) },
              }))}>
              <option value="">（默认）</option>
              {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="dbd-field">
            <span>ON UPDATE</span>
            <select className="input" value={column.ref.onUpdate || ''}
              onChange={(e) => onChange(patchColumn(doc, column.id, {
                ref: { ...column.ref!, ...(e.target.value ? { onUpdate: e.target.value } : { onUpdate: undefined }) },
              }))}>
              <option value="">（默认）</option>
              {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}

/** 设置视图里的「设计名 / 方言」：低频操作，收进第二层。 */
export function DesignMetaSection({ doc, onChange }: {
  doc: DbDesignDoc; onChange: (doc: DbDesignDoc) => void;
}) {
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head"><strong>设计信息</strong></div>
      <label className="dbd-field">
        <span>设计名</span>
        <input className="input" value={doc.title || ''} placeholder="未命名设计"
          onChange={(e) => onChange(setTitle(doc, e.target.value))} />
      </label>
      <label className="dbd-field">
        <span>导出方言</span>
        <select className="input" value={doc.dialect}
          onChange={(e) => onChange(setDialect(doc, e.target.value as DbDesignDoc['dialect']))}>
          {DBDESIGN_DIALECTS.map((d) => <option key={d} value={d}>{DIALECT_LABELS[d]}</option>)}
        </select>
      </label>
    </div>
  );
}
