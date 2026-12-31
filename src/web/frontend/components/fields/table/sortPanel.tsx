// 排序浮层（D 节）：标题「设置排序条件」+ 条件行（拖拽把手 / 字段选择器 / 两段方向 / 删除）+ 选择条件。
// #214 照飞书实时版：518 宽、标题 ? 帮助、无序号列、方向分段控件、选择条件按钮 98×32。
// 排序只影响展示（D5）：不改 rows 落盘顺序；条件存进当前视图（D6）。
// #214：补「自动排序」真开关（view.autoSort，默认开）：关掉后改值保持当前行序，排序条件变化才重排。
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
  autoSort?: boolean;
  onChange: (next: SortCondition[]) => void;
  onAutoSort?: (next: boolean) => void;
  onSaveAsView?: () => void;
  onClose: () => void;
  onBack?: () => void;
}

export function SortPanel({ columns, sorts, autoSort = true, onChange, onAutoSort, onSaveAsView, onClose, onBack }: SortPanelProps) {
  const [pick, setPick] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [pickQuery, setPickQuery] = useState('');
  usePopoverBack(pick !== null ? () => setPick(null) : adding ? () => setAdding(false) : (onBack ? onBack : null));

  const colOf = (key: string) => columns.find((c) => c.key === key) || null;
  const drag = useListDrag((from: number, insertAt: number) => {
    const next = reorderAt(sorts, from, insertAt);
    if (next !== sorts) onChange(next);
  }, { axis: 'y' });

  const free = useMemo(() => columns.filter((c) => !sorts.some((s) => s.field === c.key)), [columns, sorts]);

  if (adding) {
    return (
      <div className="tbl-panel tbl-sortpanel">
        <PopoverHead title="选择字段" onBack={() => setAdding(false)} onClose={onClose} />
        <FieldPickerList
          columns={free}
          value={undefined}
          exclude={[]}
          query={pickQuery}
          onQuery={setPickQuery}
          onPick={(key) => {
            onChange([...sorts, { field: key, dir: 'asc' }]);
            setAdding(false);
          }}
        />
      </div>
    );
  }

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
    <div className="tbl-panel tbl-sortpanel">
      <PopoverHead
        title="设置排序条件"
        onBack={onBack}
        onClose={onClose}
        help
        right={(
          <span className="tbl-autosort">
            <span className="tbl-autosort-label">自动排序</span>
            <button
              type="button"
              role="switch"
              aria-checked={autoSort}
              aria-label="自动排序"
              className={`tbl-switch${autoSort ? ' on' : ''}`}
              onClick={() => onAutoSort?.(!autoSort)}
            >
              <span className="tbl-switch-knob" />
            </button>
          </span>
        )}
      />
      <div className="tbl-rows" role="list" aria-label="排序条件">
        {sorts.map((s, i) => {
          const col = colOf(s.field);
          const labels = dirLabels(col?.type || 'text');
          const setDir = (dir: 'asc' | 'desc') => onChange(sorts.map((x, idx) => (idx === i ? { ...x, dir } : x)));
          return (
            <div key={`${s.field}:${i}`} className={`tbl-row tbl-sortrow${drag.dropClass(i)}`} data-tbl-sort={i} {...drag.itemProps(i)}>
              <span className="tbl-rowgrip" {...drag.dragStartProps(i)} title="拖动调整优先级" aria-label="拖动调整优先级">
                <Icon name="grip" size="sm" />
              </span>
              <button type="button" className="tbl-fieldbtn" title="选择排序字段" aria-label="选择排序字段" onClick={() => { setPickQuery(''); setPick(i); }}>
                {col ? <ColumnIcon col={col} /> : null}
                <span className="nowrap">{col ? col.label : s.field}</span>
                <Icon name="chevron" size="sm" />
              </button>
              {/* #214 照飞书：方向是两段式分段控件（白底滑块 + 主蓝选中字），不是单个按钮轮换 */}
              <div className="tbl-dirseg" role="group" aria-label="排序方向">
                <button
                  type="button"
                  className={`tbl-dirbtn${s.dir === 'asc' ? ' on' : ''}`}
                  aria-pressed={s.dir === 'asc'}
                  onClick={() => setDir('asc')}
                >
                  {labels[0]}
                </button>
                <button
                  type="button"
                  className={`tbl-dirbtn${s.dir === 'desc' ? ' on' : ''}`}
                  aria-pressed={s.dir === 'desc'}
                  onClick={() => setDir('desc')}
                >
                  {labels[1]}
                </button>
              </div>
              <IconButton name="x" label="删除排序条件" onClick={() => onChange(sorts.filter((_, idx) => idx !== i))} />
            </div>
          );
        })}
      </div>
      <div className="tbl-condfoot">
        <button
          type="button"
          className="tbl-fieldbtn tbl-addcondbtn"
          data-tbl-add-sort=""
          disabled={!free.length}
          aria-label="选择条件"
          onClick={() => { setPickQuery(''); setAdding(true); }}
        >
          <span className="nowrap">选择条件</span>
          <Icon name="chevron" size="sm" />
        </button>
      </div>
      {free.length ? null : <div className="tbl-hint">所有可见列都已经在排序条件里了</div>}
      {onSaveAsView && sorts.length ? (
        <div className="tbl-saveasrow">
          <button type="button" className="tbl-saveas" onClick={onSaveAsView}>另存为新视图</button>
        </div>
      ) : null}
    </div>
  );
}
