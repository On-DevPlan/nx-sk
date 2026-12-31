// 主表格（A 节）：视图标签栏 + 工具条在 index.tsx；这里只画数据区——
// 表头（类型图标 + 列名 + 调整宽度把手 + ⋯）、数据行、分组组头、表尾统计、公式错误与空态。
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import type { PopoverAnchor } from '../../ui/popover.tsx';
import { alignOf, CellInput, ColumnIcon, fillClassOf, pillToneClass } from './ui.tsx';
import { formatCellValue } from '../../../../../shared/fields/table/index.ts';

// #214：面板不再有「单位」编辑，旧数据带 unit 也不在 UI 追加单位（CLI/API 保留原样）。
const uiText = (col: any, value: unknown) => formatCellValue(col && col.unit ? { ...col, unit: '' } : col, value);
import type { AppliedView, NormColumn, TableView } from '../../../../../shared/fields/table/index.ts';

const GUTTER = 44;
const TRAIL = 34;

export interface TableGridProps {
  rootRef: RefObject<HTMLDivElement>;
  cols: NormColumn[];
  visibleCols: NormColumn[];
  view: TableView;
  table: any;
  applied: AppliedView;
  mask: boolean;
  liveWidth: Record<string, number>;
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (key: string) => void;
  colDrag: any;
  rowDrag: any;
  rowDragEnabled: boolean;
  resizing: boolean;
  onOpenColCard: (idx: number, anchor: PopoverAnchor) => void;
  onOpenRowMenu: (idx: number, anchor: PopoverAnchor) => void;
  /** 双击行（非控件区）打开这一行的记录详情（Peek 列视图）。 */
  onOpenRecord: (idx: number) => void;
  onResizeStart: (e: ReactPointerEvent, col: any) => void;
  onResizeReset: (key: string) => void;
  onSetCell: (rowIndex: number, key: string, v: any) => void;
  onAddOption: (rowIndex: number, key: string, option: string) => void;
  onEnterFrom: (rowIndex: number, col: any) => void;
  onArrowFrom: (rowIndex: number, col: any, dir: number) => void;
  onAddRowClick: () => void;
  /** 在指定行下方插入一行（行 hover 工具条的 ＋，照飞书，任务 #211）。 */
  onInsertAfter: (rowIndex: number) => void;
  onAddColumnClick: () => void;
}

function rectOf(el: Element): PopoverAnchor {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, bottom: r.bottom, right: r.right };
}

export function TableGrid(props: TableGridProps) {
  const {
    cols, visibleCols, view, table, applied, mask, liveWidth, collapsedGroups, onToggleGroup,
    colDrag, rowDrag, rowDragEnabled, resizing, onOpenColCard, onOpenRowMenu, onOpenRecord,
    onResizeStart, onResizeReset, onSetCell, onAddOption, onEnterFrom, onArrowFrom, onAddRowClick, onInsertAfter, onAddColumnClick,
  } = props;

  if (!cols.length) {
    return (
      <div className="tf-empty hint">
        这张表还没有列。先「添加列」，或一次把整份数据写进来（CLI 的 columns + rows）。
        <div className="tbl-emptyact">
          <button type="button" className="btn small" onClick={onAddColumnClick}>＋ 添加列</button>
        </div>
      </div>
    );
  }

  // #214：未设 width 的列按飞书默认列宽 160（旧默认 minmax(96px,1fr) 在窄容器里挤成 101px，
  // 表头 / 日期被截断成「下…」「2026/12/」；飞书实测列宽 100–235，文字列约 160–200）。
  const DEFAULT_COL_W = 160;
  const widthOf = (c: NormColumn) => liveWidth[c.key] ?? c.width;
  const grid = `${GUTTER}px ${visibleCols.map((c) => { const w = widthOf(c); return w ? `${w}px` : `minmax(${DEFAULT_COL_W}px, 1fr)`; }).join(' ')} ${TRAIL}px`;
  const minWidth = visibleCols.reduce((sum, c) => sum + (widthOf(c) || DEFAULT_COL_W), 0) + GUTTER + TRAIL;
  const groupCol = view.group ? cols.find((c) => c.key === view.group) : null;

  const renderRow = (row: any) => {
    const rawIdx = row.index;
    const dragging = rowDrag.draggingIndex === rawIdx;
    const titleCol = visibleCols[0];
    const rowTitle = titleCol ? (uiText(titleCol, row.values[titleCol.key]) || '未命名记录') : '未命名记录';
    return (
      <div
        key={rawIdx}
        className={`tf-row${dragging ? ' dragging' : ''}${rowDragEnabled ? rowDrag.dropClass(rawIdx) : ''}`}
        data-tbl-row={rawIdx}
        style={{ gridTemplateColumns: grid }}
        title="双击空白处打开这条记录的详情"
        onDoubleClick={(e) => {
          const t = e.target as HTMLElement;
          if (t.closest('input,button,a,label,.tf-selectcell,.tf-grip')) return;
          onOpenRecord(rawIdx);
        }}
        {...(rowDragEnabled ? rowDrag.itemProps(rawIdx) : {})}
      >
        <div className="tf-gutter">
          <span className="tf-rownum">{rawIdx + 1}</span>
          <button
            type="button"
            className="tf-row-more"
            title="这一行的操作"
            aria-label={`第 ${rawIdx + 1} 行操作`}
            onClick={(e) => onOpenRowMenu(rawIdx, rectOf(e.currentTarget))}
          >⋮</button>
          {rowDragEnabled ? (
            <span {...rowDrag.handleProps(rawIdx)} className="tf-grip" title="拖动调整这一行的顺序" />
          ) : (
            <span className="tf-grip tbl-grip-off" title="清除筛选 / 排序 / 分组后可拖动行" aria-hidden />
          )}
        </div>
        {visibleCols.map((c, vi) => {
          const err = row.errors[c.key];
          // 照飞书：行 hover 时首列盖一层「记录标题 + 打开记录 + 下方插入一行」工具条；
          // 容器不吃指针事件（点击标题仍落到下面的输入框，聚焦后 :focus-within 自动让位），只有按钮可点。
          const hoverBar = vi === 0 ? (
            <div className="tf-cellhover">
              <span className="tf-cellhover-title">{rowTitle}</span>
              <button
                type="button"
                className="tf-cellhover-btn"
                title="打开记录详情"
                aria-label={`打开第 ${rawIdx + 1} 行记录`}
                onClick={(e) => { e.stopPropagation(); onOpenRecord(rawIdx); }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <Icon name="open-record" size="md" />
              </button>
              <button
                type="button"
                className="tf-cellhover-btn"
                title="在下方插入一行"
                aria-label={`在第 ${rawIdx + 1} 行下方插入一行`}
                onClick={(e) => { e.stopPropagation(); onInsertAfter(rawIdx); }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <Icon name="plus" size="md" />
              </button>
            </div>
          ) : null;
          if (c.computed) {
            const text = err ? '#错误' : uiText(c, row.values[c.key]);
            return (
              <div key={c.key} className={`tf-td tf-calc ${alignOf(c)}`} title={err || `= ${c.formula}`}>
                <span className={err ? 'tf-err' : ''}>{err ? '#错误' : text || '—'}</span>
                {hoverBar}
              </div>
            );
          }
          const fill = fillClassOf(c, row.values[c.key], view.colors);
          return (
            <div key={c.key} className={`tf-td ${alignOf(c)}${err ? ' has-err' : ''}${fill}`} title={err || ''}>
              <CellInput
                col={c}
                value={row.raw?.[c.key]}
                mask={mask}
                cellRef={`${rawIdx}:${c.key}`}
                onPatch={(v) => onSetCell(rawIdx, c.key, v)}
                onEnter={() => onEnterFrom(rawIdx, c)}
                onArrow={(d) => onArrowFrom(rawIdx, c, d)}
                colorMap={view.colors?.[c.key]}
                onCreateOption={(label) => onAddOption(rawIdx, c.key, label)}
              />
              {hoverBar}
            </div>
          );
        })}
        <div className="tf-td tf-td-add" />
      </div>
    );
  };

  return (
    <div className="tf-scroll">
      <div className="tf-body" data-row-height={view.rowHeight} style={{ minWidth }}>
        {/* 表头：整格可拖（搬列）；右边界是调整宽度把手（A7）；hover 出 ⋯（直接打开该列属性卡） */}
        <div className="tf-row tf-head" style={{ gridTemplateColumns: grid }}>
          <div className="tf-gutter tf-gutter-head" />
          {visibleCols.map((c, vi) => {
            const globalIdx = cols.findIndex((x) => x.key === c.key);
            return (
              <div
                key={c.key}
                className={`tf-th ${alignOf(c)}${colDrag.dropClass(vi)}`}
                {...colDrag.dragStartProps(vi)}
                {...colDrag.itemProps(vi)}
                draggable={!resizing}
              >
                <ColumnIcon col={c} />
                <span className="tf-th-label" title={c.hint || (c.computed ? `计算列：${c.formula}` : c.label)}>{c.label}</span>
                {c.sensitive ? <span className="tf-badge bad" title="这一列的值密文落盘">密</span> : null}
                <button
                  type="button"
                  className="tf-th-more"
                  title="这一列的设置"
                  aria-label={`「${c.label}」列设置`}
                  onClick={(e) => { e.stopPropagation(); onOpenColCard(globalIdx, rectOf(e.currentTarget)); }}
                ><Icon name="dots" size="sm" /></button>
                <span
                  className="tbl-colresize"
                  role="separator"
                  aria-label={`调整「${c.label}」列宽`}
                  title="拖动调整列宽（双击恢复默认）"
                  draggable={false}
                  onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  onPointerDown={(e) => onResizeStart(e, c)}
                  onDoubleClick={(e) => { e.stopPropagation(); onResizeReset(c.key); }}
                />
              </div>
            );
          })}
          <div className="tf-th-add">
            <button
              type="button"
              className="tf-th-add-btn"
              title="在最右边添加一列"
              aria-label="在最右边添加一列"
              onClick={() => { onAddColumnClick(); }}
            ><Icon name="plus" size="sm" /></button>
          </div>
        </div>

        {/* 数据行：按视图（筛选 → 分组 → 组内排序）渲染 */}
        {applied.groups ? applied.groups.map((g) => {
          const collapsed = !!collapsedGroups[`${view.id}:${view.group}:${g.key}`];
          const fill = groupCol ? (fillClassOf(groupCol, g.value, view.colors) || ` ${pillToneClass(groupCol, String(g.value ?? ''))}`) : '';
          return (
            <div key={g.key} className="tbl-groupsection">
              <button
                type="button"
                className="tbl-grouphead"
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? '展开' : '收起'}分组「${g.label}」`}
                onClick={() => onToggleGroup(`${view.id}:${view.group}:${g.key}`)}
              >
                <Icon name="chevron" size="sm" className={collapsed ? 'tbl-rot-l' : ''} />
                <span className={`tbl-grouplabel${fill}`}>{g.label}</span>
                <span className="tbl-count">{g.rows.length} 条记录</span>
              </button>
              {collapsed ? null : g.rows.map(renderRow)}
            </div>
          );
        }) : applied.rows.map(renderRow)}

        {!applied.rows.length && table.count === 0 ? (
          <div className="tbl-norows hint">还没有行</div>
        ) : null}
        {!applied.rows.length && table.count > 0 ? (
          <div className="tbl-norows hint">没有符合筛选条件的行</div>
        ) : null}

        {/* 表尾统计（默认开启；口径随筛选后的可见行走，E4） */}
        {applied.totals.map((t: any, ti: number) => (
          <div key={`t${ti}`} className="tf-row tf-total" style={{ gridTemplateColumns: grid }}>
            <div className="tf-gutter" />
            {visibleCols.map((c, idx) => {
              const err = t.errors[c.key];
              const txt = err ? '#错误' : (t.texts[c.key] ?? '');
              if (idx === 0) {
                return (
                  <div key={c.key} className={`tf-td ${alignOf(c)}`} title={err || ''}>
                    <span className="tf-sum-label">{t.label}</span>
                    {txt ? <span className="tf-sum-val">{txt}</span> : null}
                    {!txt && t.text ? <span className="tf-sum-val">{t.text}</span> : null}
                  </div>
                );
              }
              return (
                <div key={c.key} className={`tf-td ${alignOf(c)}`} title={err || ''}>
                  <span className={err ? 'tf-err' : 'tf-sum-val'}>{txt}</span>
                </div>
              );
            })}
            <div className="tf-td tf-td-add" />
          </div>
        ))}

        {/* 新建行：表尾一整行，照飞书只在左沟画一个 ＋（没有文案） */}
        <button type="button" className="tf-addrow" style={{ gridTemplateColumns: grid }} title="新建一行" aria-label="新建一行" onClick={onAddRowClick}>
          <span className="tf-gutter"><span className="tf-plus"><Icon name="plus" size="sm" /></span></span>
          <span className="tf-addrow-label" style={{ gridColumn: '2 / -1' }} />
        </button>
      </div>
    </div>
  );
}
