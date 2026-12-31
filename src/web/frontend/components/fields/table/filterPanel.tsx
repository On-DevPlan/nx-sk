// 筛选浮层（E 节）：满足全部 / 满足任一 + 条件列表（字段选择器 / 操作符 / 值控件）+ 清空。
// 字段选择器与排序 / 分组共用 ui.tsx 的 FieldPickerList（E7）。
import { useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import { ColumnIcon, FieldPickerList, IconButton } from './ui.tsx';
import { OP_LABELS, opsForType } from '../../../../../shared/fields/table/index.ts';
import type { FilterCondition, TableFilter } from '../../../../../shared/fields/table/index.ts';

export interface FilterPanelProps {
  columns: any[];
  filter: TableFilter;
  onChange: (next: TableFilter) => void;
  onSaveAsView?: () => void;
  onClose: () => void;
  onBack?: () => void;
}

function emptyCond(field: string, type: string): FilterCondition {
  const ops = opsForType(type);
  return { field, op: ops[0], value: '' };
}

export function FilterPanel({ columns, filter, onChange, onSaveAsView, onClose, onBack }: FilterPanelProps) {
  const [pick, setPick] = useState<number | null>(null);
  const [pickQuery, setPickQuery] = useState('');
  usePopoverBack(pick !== null ? () => setPick(null) : (onBack ? onBack : null));

  const colOf = (key: string) => columns.find((c) => c.key === key) || null;
  const patch = (i: number, next: Partial<FilterCondition>) => {
    const conditions = filter.conditions.map((c, idx) => (idx === i ? { ...c, ...next } : c));
    onChange({ ...filter, conditions });
  };
  const remove = (i: number) => onChange({ ...filter, conditions: filter.conditions.filter((_, idx) => idx !== i) });
  const add = () => {
    const free = columns.find((c) => !filter.conditions.some((x) => x.field === c.key)) || columns[0];
    if (!free) return;
    onChange({ ...filter, conditions: [...filter.conditions, emptyCond(free.key, free.type)] });
  };

  if (pick !== null) {
    const cond = filter.conditions[pick];
    const col = cond ? colOf(cond.field) : null;
    return (
      <div className="tbl-panel">
        <PopoverHead title="选择字段" onBack={() => setPick(null)} onClose={onClose} />
        <FieldPickerList
          columns={columns}
          value={cond?.field}
          query={pickQuery}
          onQuery={setPickQuery}
          onPick={(key) => {
            const next = colOf(key);
            if (next) patch(pick, { ...emptyCond(key, next.type) });
            setPick(null);
          }}
        />
        {col ? null : <div className="tbl-empty hint">这一列已不存在</div>}
      </div>
    );
  }

  return (
    <div className="tbl-panel tbl-filterpanel">
      <PopoverHead title="设置筛选条件" onBack={onBack} onClose={onClose} help />
      {filter.conditions.length ? (
        <div className="tbl-logic" role="group" aria-label="条件关系">
          <button type="button" className={`tbl-seg${filter.logic === 'and' ? ' on' : ''}`} aria-pressed={filter.logic === 'and'} onClick={() => onChange({ ...filter, logic: 'and' })}>满足全部</button>
          <button type="button" className={`tbl-seg${filter.logic === 'or' ? ' on' : ''}`} aria-pressed={filter.logic === 'or'} onClick={() => onChange({ ...filter, logic: 'or' })}>满足任一</button>
          <span className="grow" />
          <button type="button" className="btn small ghost" onClick={() => onChange({ ...filter, conditions: [] })}>清空</button>
        </div>
      ) : null}
      <div className="tbl-rows">
        {filter.conditions.map((cond, i) => {
          const col = colOf(cond.field);
          if (!col) {
            return (
              <div key={i} className="tbl-row tbl-cond">
                <span className="tbl-rowlabel">字段已不存在（{cond.field}）</span>
                <IconButton name="x" label="删除筛选条件" onClick={() => remove(i)} />
              </div>
            );
          }
          const ops = opsForType(col.type);
          const noValue = cond.op === 'isEmpty' || cond.op === 'isNotEmpty';
          const val = cond.value;
          return (
            <div key={i} className="tbl-condwrap" data-tbl-cond={i}>
              <div className="tbl-cond">
                <button type="button" className="tbl-fieldbtn" title="选择字段" aria-label="选择字段" onClick={() => { setPickQuery(''); setPick(i); }}>
                  <ColumnIcon col={col} />
                  <span className="nowrap">{col.label}</span>
                </button>
                <select
                  className="tbl-input tbl-op"
                  aria-label="操作符"
                  value={cond.op}
                  onChange={(e) => patch(i, { op: e.target.value, value: opsForType(col.type).includes(e.target.value) ? (e.target.value === 'isEmpty' || e.target.value === 'isNotEmpty' ? '' : cond.value) : '' })}
                >
                  {ops.map((op) => <option key={op} value={op}>{OP_LABELS[op] || op}</option>)}
                </select>
                <IconButton name="x" label="删除筛选条件" onClick={() => remove(i)} />
              </div>
              {noValue ? null : (
                <div className="tbl-condval">
                  {col.type === 'bool' ? (
                    <select className="tbl-input" aria-label="筛选值" value={val === true || val === 'true' ? 'true' : 'false'} onChange={(e) => patch(i, { value: e.target.value === 'true' })}>
                      <option value="true">是</option>
                      <option value="false">否</option>
                    </select>
                  ) : col.type === 'select' ? (
                    <select className="tbl-input" aria-label="筛选值" value={String(val ?? '')} onChange={(e) => patch(i, { value: e.target.value })}>
                      <option value="">（未选）</option>
                      {(col.options || []).map((o: string) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : col.type === 'number' ? (
                    <input className="tbl-input num" type="number" step="any" aria-label="筛选值" value={val === null || val === undefined ? '' : String(val)} onChange={(e) => patch(i, { value: e.target.value })} />
                  ) : col.type === 'date' || col.type === 'month' ? (
                    <input className="tbl-input" type={col.type} aria-label="筛选值" value={String(val ?? '')} onChange={(e) => patch(i, { value: e.target.value })} />
                  ) : (
                    <input className="tbl-input" type="text" aria-label="筛选值" placeholder={col.type === 'tags' ? '多个值用逗号分隔' : '筛选值'} value={Array.isArray(val) ? val.join('、') : String(val ?? '')} onChange={(e) => patch(i, { value: e.target.value })} />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" className="tbl-row tbl-addrow-btn tbl-condfoot" data-tbl-add-cond="" disabled={!columns.length} onClick={add}>
        <span className="tbl-grip-space" /><Icon name="plus" size="md" /><span className="tbl-rowlabel">添加条件</span>
      </button>
      {columns.length ? null : <div className="tbl-empty hint">当前没有列，先添加字段</div>}
      {onSaveAsView && filter.conditions.length ? (
        <div className="tbl-saveasrow">
          <button type="button" className="tbl-saveas" onClick={onSaveAsView}>另存为新视图</button>
        </div>
      ) : null}
    </div>
  );
}
