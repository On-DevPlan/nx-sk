// 分组浮层（F 节）：照飞书实时版（#214）——标题「设置分组条件 ?」+ 条件行（把手 / 字段 98×32 /
// 「选项顺序 · 选项倒序」分段 / ×）+ 98×32「选择条件 ▾」；字段选择器复用 FieldPickerList（E7）。
import { useMemo, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import { ColumnIcon, FieldPickerList } from './ui.tsx';
import { isGroupable } from '../../../../../shared/fields/table/index.ts';

export interface GroupPanelProps {
  columns: any[];
  group: string;
  groupDir?: 'asc' | 'desc';
  onChange: (next: string) => void;
  onChangeDir?: (next: 'asc' | 'desc') => void;
  onSaveAsView?: () => void;
  onClose: () => void;
  onBack?: () => void;
}

export function GroupPanel({ columns, group, groupDir = 'asc', onChange, onChangeDir, onSaveAsView, onClose, onBack }: GroupPanelProps) {
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState(false);
  const groupable = useMemo(() => columns.filter((c) => isGroupable(c)), [columns]);
  const col = group ? columns.find((c) => c.key === group) : null;
  usePopoverBack(picking ? () => setPicking(false) : (onBack || null));

  if (picking) {
    return (
      <div className="tbl-panel tbl-grouppanel">
        <PopoverHead title="选择字段" onBack={() => setPicking(false)} onClose={onClose} />
        <FieldPickerList
          columns={groupable}
          value={group}
          query={q}
          onQuery={setQ}
          onPick={(key) => { onChange(key); setPicking(false); }}
          placeholder="搜索字段"
        />
      </div>
    );
  }

  return (
    <div className="tbl-panel tbl-grouppanel">
      <PopoverHead title="设置分组条件" onBack={onBack} onClose={onClose} help />
      <div className="tbl-rows" role="list" aria-label="分组条件">
        {col ? (
          <div className="tbl-row tbl-sortrow">
            <span className="tbl-rowgrip" aria-hidden><Icon name="grip" size="sm" /></span>
            <button
              type="button"
              className="tbl-fieldbtn"
              title="选择分组字段"
              aria-label="选择分组字段"
              data-tbl-group-field={col.key}
              onClick={() => { setQ(''); setPicking(true); }}
            >
              <ColumnIcon col={col} />
              <span className="nowrap">{col.label}</span>
              <Icon name="chevron" size="sm" />
            </button>
            <div className="tbl-dirseg" role="group" aria-label="分组方向">
              <button
                type="button"
                className={`tbl-dirbtn${groupDir !== 'desc' ? ' on' : ''}`}
                aria-pressed={groupDir !== 'desc'}
                data-tbl-groupdir="asc"
                onClick={() => onChangeDir?.('asc')}
              >
                选项顺序
              </button>
              <button
                type="button"
                className={`tbl-dirbtn${groupDir === 'desc' ? ' on' : ''}`}
                aria-pressed={groupDir === 'desc'}
                data-tbl-groupdir="desc"
                onClick={() => onChangeDir?.('desc')}
              >
                选项倒序
              </button>
            </div>
            <button type="button" className="tbl-iconbtn" aria-label="清除分组" title="清除分组" data-tbl-group-clear="" onClick={() => onChange('')}>
              <Icon name="x" size="lg" />
            </button>
          </div>
        ) : null}
      </div>
      {!col ? (
        <div className="tbl-condfoot">
          <button
            type="button"
            className="tbl-fieldbtn tbl-addcondbtn"
            data-tbl-group-add=""
            disabled={!groupable.length}
            aria-label="选择条件"
            onClick={() => { setQ(''); setPicking(true); }}
          >
            <span className="nowrap">选择条件</span>
            <Icon name="chevron" size="sm" />
          </button>
        </div>
      ) : null}
      {!groupable.length ? (
        <div className="tbl-empty hint">当前没有可分组的列（只有单选 / 勾选列可分组）</div>
      ) : null}
      {onSaveAsView && col ? (
        <div className="tbl-saveasrow">
          <button type="button" className="tbl-saveas" onClick={onSaveAsView}>另存为新视图</button>
        </div>
      ) : null}
    </div>
  );
}
