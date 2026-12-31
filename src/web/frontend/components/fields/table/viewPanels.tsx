// 视图配置一级面板（H3 / G1）+ 子面板：属性可见性（G2–G6）/ 行高（G7）/ 填色（G8）。
// 一级列表照 Notion 的 View settings：布局 / 属性可见性 / 筛选 / 排序 / 分组 / 行高 / 填色 / 统计行。
import { useMemo, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import { reorderAt, useListDrag } from '../../listDrag/index.tsx';
import { PopoverHead, usePopoverBack } from '../../ui/popover.tsx';
import { ColumnIcon, IconButton, SearchBox, Toggle, useListNav } from './ui.tsx';
import {
  COLOR_LABELS, COLOR_TOKENS, ROW_HEIGHTS, ROW_HEIGHT_LABELS,
} from '../../../../../shared/fields/table/index.ts';
import type { SortCondition, TableFilter, TableView } from '../../../../../shared/fields/table/index.ts';
import { FilterPanel } from './filterPanel.tsx';
import { SortPanel } from './sortPanel.tsx';
import { GroupPanel } from './groupPanel.tsx';

type Sub = null | 'visibility' | 'filter' | 'sort' | 'group' | 'rowHeight' | 'color';

export interface ViewSettingsProps {
  columns: any[];
  view: TableView;
  summaryOn: boolean;
  onSummary: (on: boolean) => void;
  onPatchView: (patch: Partial<TableView>) => void;
  onFilter: (next: TableFilter) => void;
  onSorts: (next: SortCondition[]) => void;
  onGroup: (key: string) => void;
  onHidden: (next: string[]) => void;
  onReorderColumns: (from: number, insertAt: number) => void;
  onClose: () => void;
  onBack?: () => void;
}

export function ViewSettingsPanel(props: ViewSettingsProps) {
  const { columns, view, summaryOn, onSummary, onPatchView, onFilter, onSorts, onGroup, onHidden, onReorderColumns, onClose, onBack } = props;
  const [sub, setSub] = useState<Sub>(null);
  usePopoverBack(sub ? () => setSub(null) : (onBack ? onBack : null));
  const back = () => setSub(null);

  const visibleCount = columns.length - view.hiddenFields.length;
  const groupCol = columns.find((c) => c.key === view.group);
  const rows: Array<{ key: string; icon: any; label: string; right?: any; onClick?: () => void }> = [
    { key: 'layout', icon: <Icon name="grid" size="lg" />, label: '布局', right: <span className="tbl-rowsub">表格</span> },
    { key: 'visibility', icon: <Icon name="eye" size="lg" />, label: '属性可见性', right: <span className="tbl-rowsub">{visibleCount}</span>, onClick: () => setSub('visibility') },
    { key: 'filter', icon: <Icon name="filter" size="lg" />, label: '筛选', right: <span className="tbl-rowsub">{view.filter.conditions.length || ''}</span>, onClick: () => setSub('filter') },
    { key: 'sort', icon: <Icon name="sort" size="lg" />, label: '排序', right: <span className="tbl-rowsub">{view.sorts.length || ''}</span>, onClick: () => setSub('sort') },
    { key: 'group', icon: <Icon name="group" size="lg" />, label: '分组', right: <span className="tbl-rowsub">{groupCol ? groupCol.label : ''}</span>, onClick: () => setSub('group') },
    { key: 'rowHeight', icon: <Icon name="row-height" size="lg" />, label: '行高', right: <span className="tbl-rowsub">{ROW_HEIGHT_LABELS[view.rowHeight]}</span>, onClick: () => setSub('rowHeight') },
    { key: 'color', icon: <Icon name="palette" size="lg" />, label: '填色', onClick: () => setSub('color') },
  ];
  const nav = useListNav(rows.length, (i) => rows[i]?.onClick?.());


  if (sub === 'visibility') {
    return <VisibilityPanel columns={columns} hidden={view.hiddenFields} onHidden={onHidden} onReorderColumns={onReorderColumns} onClose={onClose} onBack={back} />;
  }
  if (sub === 'filter') return <FilterPanel columns={columns.filter((c) => !view.hiddenFields.includes(c.key))} filter={view.filter} onChange={onFilter} onClose={onClose} onBack={back} />;
  if (sub === 'sort') return <SortPanel columns={columns.filter((c) => !view.hiddenFields.includes(c.key))} sorts={view.sorts} onChange={onSorts} onClose={onClose} onBack={back} />;
  if (sub === 'group') return <GroupPanel columns={columns} group={view.group} onChange={onGroup} onClose={onClose} onBack={back} />;
  if (sub === 'rowHeight') return <RowHeightPanel value={view.rowHeight} onChange={(rowHeight) => onPatchView({ rowHeight })} onClose={onClose} onBack={back} />;
  if (sub === 'color') return <ColorPanel columns={columns} colors={view.colors} onChange={(colors) => onPatchView({ colors })} onClose={onClose} onBack={back} />;

  return (
    <div className="tbl-panel" data-tbl-panel="view">
      <PopoverHead title="视图配置" onBack={onBack} onClose={onClose} />
      <div className="tbl-rows" role="listbox" aria-label="视图配置" onKeyDown={nav.onKeyDown}>
        {rows.map((r, i) => (
          r.onClick ? (
            <button
              key={r.key}
              type="button"
              role="option"
              aria-selected={false}
              className={`tbl-row${nav.active === i ? ' active' : ''}`}
              data-tbl-view-row={r.key}
              onClick={r.onClick}
              onMouseEnter={() => nav.setActive(i)}
            >
              <span className="tbl-grip-space" />
              {r.icon}
              <span className="tbl-rowlabel">{r.label}</span>
              <span className="grow" />
              {r.right}
              <Icon name="chevron" size="sm" className="tbl-rot-r tbl-arrow" />
            </button>
          ) : (
            <div key={r.key} className="tbl-row tbl-staticrow" data-tbl-view-row={r.key}>
              <span className="tbl-grip-space" />
              {r.icon}
              <span className="tbl-rowlabel">{r.label}</span>
              <span className="grow" />
              {r.right}
            </div>
          )
        ))}
      </div>
      <div className="tbl-row tbl-switchrow">
        <span className="tbl-grip-space" />
        <Icon name="row-height" size="lg" />
        <span className="tbl-rowlabel">统计行</span>
        <Toggle on={summaryOn} label="表尾统计行" onChange={onSummary} />
      </div>
    </div>
  );
}

export function RowHeightPanel({ value, onChange, onClose, onBack }: {
  value: string;
  onChange: (v: 'short' | 'medium' | 'tall') => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  usePopoverBack(onBack || null);
  const nav = useListNav(ROW_HEIGHTS.length, (i) => onChange(ROW_HEIGHTS[i]));
  return (
    <div className="tbl-panel">
      <PopoverHead title="行高" onBack={onBack} onClose={onClose} />
      <div className="tbl-rows" role="listbox" aria-label="行高">
        {ROW_HEIGHTS.map((h, i) => (
          <button
            key={h}
            type="button"
            role="option"
            aria-selected={value === h}
            className={`tbl-row${nav.active === i ? ' active' : ''}`}
            data-tbl-rowheight={h}
            onClick={() => onChange(h)}
            onMouseEnter={() => nav.setActive(i)}
          >
            <span className="tbl-grip-space" />
            <span className="tbl-rh-preview" aria-hidden data-h={h} />
            <span className="tbl-rowlabel">{ROW_HEIGHT_LABELS[h]}</span>
            <span className="tbl-check">{value === h ? <Icon name="check" size="sm" /> : null}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ColorPanel({ columns, colors, onChange, onClose, onBack }: {
  columns: any[];
  colors: Record<string, Record<string, string>>;
  onChange: (next: Record<string, Record<string, string>>) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  usePopoverBack(onBack || null);
  const selectCols = columns.filter((c) => c.type === 'select' && !c.computed && (c.options?.length));
  const setColor = (colKey: string, option: string, token: string | null) => {
    const next: Record<string, Record<string, string>> = {};
    for (const [k, m] of Object.entries(colors || {})) next[k] = { ...m };
    if (!next[colKey]) next[colKey] = {};
    if (token) next[colKey][option] = token;
    else delete next[colKey][option];
    if (!Object.keys(next[colKey]).length) delete next[colKey];
    onChange(next);
  };
  return (
    <div className="tbl-panel tbl-colorpanel">
      <PopoverHead title="设置填色条件" onBack={onBack} onClose={onClose} help />
      <div className="tbl-rows">
        {selectCols.map((c) => (
          <div key={c.key} className="tbl-colorblock">
            <div className="tbl-row tbl-staticrow">
              <span className="tbl-grip-space" />
              <ColumnIcon col={c} />
              <span className="tbl-rowlabel">{c.label}</span>
            </div>
            {(c.options || []).map((opt: string) => {
              const cur = colors?.[c.key]?.[opt] || '';
              return (
                <div key={opt} className="tbl-row tbl-colorrow" data-tbl-color={c.key}>
                  <span className="tbl-grip-space" />
                  <span className={`tbl-optpill${cur ? ` tbl-fill-${cur}` : ''}`}>{opt}</span>
                  <span className="grow" />
                  <button
                    type="button"
                    className={`tbl-swatch tbl-swatch-none${cur === '' ? ' on' : ''}`}
                    title="不填色（默认）"
                    aria-label={`「${opt}」不填色`}
                    aria-pressed={cur === ''}
                    onClick={() => setColor(c.key, opt, null)}
                  >
                    <Icon name="x" size="sm" />
                  </button>
                  {COLOR_TOKENS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      className={`tbl-swatch tbl-fill-${token}${cur === token ? ' on' : ''}`}
                      title={COLOR_LABELS[token]}
                      aria-label={`「${opt}」填${COLOR_LABELS[token]}`}
                      aria-pressed={cur === token}
                      onClick={() => setColor(c.key, opt, token)}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
        {!selectCols.length ? <div className="tbl-empty hint">没有可填色的单选列（先建一个带选项的「单选」列）</div> : null}
      </div>
    </div>
  );
}

export function VisibilityPanel({ columns, hidden, onHidden, onReorderColumns, onClose, onBack }: {
  columns: any[];
  hidden: string[];
  onHidden: (next: string[]) => void;
  onReorderColumns: (from: number, insertAt: number) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [q, setQ] = useState('');
  usePopoverBack(onBack || null);
  const hiddenSet = new Set(hidden);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return columns.map((c, idx) => ({ c, idx })).filter(({ c }) => !needle || `${c.label} ${c.key}`.toLowerCase().includes(needle));
  }, [columns, q]);

  const drag = useListDrag((from: number, insertAt: number) => {
    if (reorderAt(columns.map((c) => c.key), from, insertAt) !== columns.map((c) => c.key)) onReorderColumns(from, insertAt);
  }, { axis: 'y' });

  const primaryKey = columns[0]?.key ?? '';
  const targets = filtered.map(({ c, idx }) => ({ key: c.key, idx })).filter(({ key, idx }) => idx !== 0 && key !== primaryKey);
  const allHidden = targets.length > 0 && targets.every(({ key }) => hiddenSet.has(key));
  const toggleAll = () => {
    const want = targets.map(({ key }) => key);
    if (allHidden) onHidden(hidden.filter((k) => !want.includes(k)));
    else onHidden([...hidden.filter((k) => !want.includes(k)), ...want]);
  };
  const toggle = (key: string) => {
    if (key === primaryKey) return;
    if (hiddenSet.has(key)) onHidden(hidden.filter((k) => k !== key));
    else onHidden([...hidden, key]);
  };
  const nav = useListNav(filtered.length, (i) => {
    const item = filtered[i];
    if (item) toggle(item.c.key);
  });

  return (
    <div className="tbl-panel" data-tbl-panel="visibility">
      <PopoverHead title="属性可见性" onBack={onBack} onClose={onClose} />
      <SearchBox value={q} onChange={(v) => { setQ(v); nav.reset(); }} placeholder="搜索属性…" onKeyDown={nav.onKeyDown} />
      <div className="tbl-subhead-row">
        <span className="tbl-subhead">表格中显示</span>
        <span className="grow" />
        <button type="button" className="btn small ghost" disabled={!targets.length} onClick={toggleAll}>
          {allHidden ? '全部显示' : '全部隐藏'}
        </button>
      </div>
      <div className="tbl-rows" role="listbox" aria-label="属性可见性">
        {filtered.map(({ c, idx }) => {
          const isHidden = hiddenSet.has(c.key);
          const locked = idx === 0 || c.key === primaryKey;
          return (
            <div
              key={c.key}
              className={`tbl-row tbl-visrow${drag.dropClass(idx)}`}
              data-tbl-vis={c.key}
              {...drag.itemProps(idx)}
            >
              <span className="tbl-rowgrip" {...drag.dragStartProps(idx)} title="拖动调整列顺序" aria-label="拖动调整列顺序">
                <Icon name="grip" size="sm" />
              </span>
              <ColumnIcon col={c} />
              <span className="tbl-rowlabel nowrap">{c.label}</span>
              <span className="grow" />
              <IconButton
                name={isHidden ? 'eye-off' : 'eye'}
                label={locked ? `「${c.label}」是主列，不能隐藏` : isHidden ? `显示「${c.label}」` : `隐藏「${c.label}」`}
                title={locked ? '第一列是主列，不能隐藏' : isHidden ? '隐藏在表格中的显示' : '在表格中隐藏'}
                disabled={locked}
                className={isHidden ? ' off' : ''}
                onClick={() => toggle(c.key)}
              />
            </div>
          );
        })}
        {!filtered.length ? <div className="tbl-empty hint">没有匹配的属性</div> : null}
      </div>
    </div>
  );
}
