// 排序浮层（D 节）：标题「设置排序条件」+ 条件行（拖拽把手 / 字段选择器 / 方向切换 / 删除）+ 添加条件。
// 排序只影响展示（D5）：不改 rows 落盘顺序；条件存进当前视图（D6）。不摆「自动排序」（D7 选择不做）。
import { useMemo, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { reorderAt, useListDrag } from '../../listDrag/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import { ColumnIcon, FieldPickerList, IconButton } from './ui.tsx';
import { dirLabels } from '../../../../../shared/fields/table/index.ts';
import type { SortCondition } from '../../../../../shared/fields/table/index.ts';

export interface SortPanelProps {
  columns: any[];
  sorts: SortCondition[];
  onChange: (next: SortCondition[]) => void;
  onClose: () => void;
  onBack?: () => void;
}

export function SortPanel({ columns, sorts, onChange, onClose, onBack }: SortPanelProps) {
  const [pick, setPick] = useState<number | null>(null);
  const [pickQuery, setPickQuery] = useState('');
  usePopoverBack(pick !== null ? () => setPick(null) : (onBack ? onBack : null));

  const colOf = (key: string) => columns.find((c) => c.key === key) || null;
  const drag = useListDrag((from: number, insertAt: number) => {
    const next = reorderAt(sorts, from, insertAt);
    if (next !== sorts) onChange(next);
  }, { axis: 'y' });

  const free = useMemo(() => columns.filter((c) => !sorts.some((s) => s.field === c.key)), [columns, sorts]);

  if (pick !== null) {
    const cur = sorts[pick];
    return (
      <div className="tbl-panel">
        <PopoverHead title="选择字段" onBack={() => setPick(null)} onClose={onClose} />
        <FieldPickerList
          columns={columns}
          value={cur?.field}
          exclude={sorts.filter((_, i) => i !== pick).map((s) => s.field)}
          query={pickQuery}
          onQuery={setPickQuery}
          placeholder="搜索字段"
          onPick={(key) => {
            const next = sorts.map((s, i) => (i === pick ? { ...s, field: key } : s));
            onChange(next);
            setPick(null);
          }}
        />
      </div>
    );
  }

  return (
    <div className="tbl-panel">
      <PopoverHead title="设置排序条件" onBack={onBack} onClose={onClose} />
      <div className="tbl-rows" role="list" aria-label="排序条件">
        {sorts.map((s, i) => {
          const col = colOf(s.field);
          const labels = dirLabels(col?.type || 'text');
          return (
            <div key={`${s.field}:${i}`} className={`tbl-row tbl-sortrow${drag.dropClass(i)}`} data-tbl-sort={i} {...drag.itemProps(i)}>
              <span className="tbl-rowgrip" {...drag.dragStartProps(i)} title="拖动调整优先级" aria-label="拖动调整优先级">
                <Icon name="grip" size="sm" />
              </span>
              <span className="tbl-ordernum" aria-hidden>{i + 1}</span>
              <button type="button" className="tbl-fieldbtn" title="选择排序字段" aria-label="选择排序字段" onClick={() => { setPickQuery(''); setPick(i); }}>
                {col ? <ColumnIcon col={col} /> : null}
                <span className="nowrap">{col ? col.label : s.field}</span>
                <Icon name="chevron" size="sm" />
              </button>
              <button
                type="button"
                className="tbl-dirbtn"
                title={`切换方向（当前：${s.dir === 'desc' ? labels[1] : labels[0]}）`}
                aria-label={`切换排序方向（当前：${s.dir === 'desc' ? labels[1] : labels[0]}）`}
                onClick={() => onChange(sorts.map((x, idx) => (idx === i ? { ...x, dir: x.dir === 'asc' ? 'desc' : 'asc' } : x)))}
              >
                {s.dir === 'desc' ? labels[1] : labels[0]}
              </button>
              <IconButton name="x" label="删除排序条件" onClick={() => onChange(sorts.filter((_, idx) => idx !== i))} />
            </div>
          );
        })}
        {!sorts.length ? <div className="tbl-empty hint">还没有排序条件</div> : null}
      </div>
      <button
        type="button"
        className="tbl-row tbl-addrow-btn"
        data-tbl-add-sort=""
        disabled={!free.length}
        onClick={() => onChange([...sorts, { field: free[0].key, dir: 'asc' }])}
      >
        <span className="tbl-grip-space" /><Icon name="plus" size="md" /><span className="tbl-rowlabel">添加条件</span>
      </button>
      {free.length ? null : <div className="tbl-hint">所有可见列都已经在排序条件里了</div>}
    </div>
  );
}
