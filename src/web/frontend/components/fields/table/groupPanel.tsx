// 分组浮层（F 节）：只列可分组列（select / bool）；单选切换分组列，清除分组一键回未分组。
import { useMemo, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import { ColumnIcon, SearchBox, useListNav } from './ui.tsx';
import { isGroupable } from '../../../../../shared/fields/table/index.ts';

export interface GroupPanelProps {
  columns: any[];
  group: string;
  onChange: (next: string) => void;
  onClose: () => void;
  onBack?: () => void;
}

export function GroupPanel({ columns, group, onChange, onClose, onBack }: GroupPanelProps) {
  const [q, setQ] = useState('');
  const groupable = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return columns.filter((c) => isGroupable(c) && (!needle || `${c.label} ${c.key}`.toLowerCase().includes(needle)));
  }, [columns, q]);
  usePopoverBack(onBack || null);
  const nav = useListNav(groupable.length + (group ? 1 : 0), (i) => {
    if (group && i === 0) { onChange(''); return; }
    const c = groupable[group ? i - 1 : i];
    if (c) onChange(c.key);
  });

  return (
    <div className="tbl-panel">
      <PopoverHead title="分组" onBack={onBack} onClose={onClose} />
      <SearchBox value={q} onChange={(v) => { setQ(v); nav.reset(); }} placeholder="搜索" ariaLabel="搜索字段" onKeyDown={nav.onKeyDown} />
      <div className="tbl-rows" role="listbox" aria-label="分组字段">
        {group ? (
          <button type="button" role="option" aria-selected={false} className={`tbl-row${nav.active === 0 ? ' active' : ''}`} data-tbl-group-clear="" onClick={() => onChange('')} onMouseEnter={() => nav.setActive(0)}>
            <span className="tbl-grip-space" />
            <Icon name="x" size="md" />
            <span className="tbl-rowlabel">清除分组</span>
          </button>
        ) : null}
        {groupable.map((c, i) => {
          const idx = group ? i + 1 : i;
          return (
            <button
              key={c.key}
              type="button"
              role="option"
              aria-selected={group === c.key}
              className={`tbl-row${nav.active === idx ? ' active' : ''}`}
              data-tbl-group-field={c.key}
              onClick={() => onChange(c.key)}
              onMouseEnter={() => nav.setActive(idx)}
            >
              <span className="tbl-grip-space" />
              <ColumnIcon col={c} />
              <span className="tbl-rowlabel nowrap">{c.label}</span>
              <span className="tbl-check">{group === c.key ? <Icon name="check" size="sm" /> : null}</span>
            </button>
          );
        })}
        {!groupable.length ? (
          <div className="tbl-empty hint">{q.trim() ? '没有匹配的字段' : '当前没有可分组的列（只有单选 / 勾选列可分组）'}</div>
        ) : null}
      </div>
    </div>
  );
}
