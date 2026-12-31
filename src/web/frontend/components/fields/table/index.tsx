// 表格字段（`type: 'table'`）的编辑界面 —— 高级多维表格的第一层（A 节：数据为主）。
//
// 主页面只呈现数据：视图标签栏 + 一行工具条（8 个入口）+ 表头/数据行/表尾统计；
// 字段配置 / 视图配置 / 筛选 / 分组 / 排序 / 行高 / 填色 全部收进悬浮的列表式浮层（B 节），
// 记录详情走 Peek 子页（I 节）按字段纵向列出（列视图）。
//
// 取舍：
//   1. 所有浮层共用 components/ui/popover.tsx 一套壳（portal / 夹紧 / 上翻 / 点外 / Esc / 焦点圈）。
//   2. 视图配置（views / activeView）写进 table 值里，plain JSON；旧值零迁移（读时补默认视图，保存写回）。
//   3. 视图引擎在 shared/fields/table/view.ts（纯函数）：筛选 → 分组 → 组内排序；Web 与单测同源。
//   4. 列顺序只有一份：doc.columns；视图只记 hiddenFields（G5：拖表头与属性可见性拖拽共用一份列序）。
//   5. 所有属性修改即时 commit（C9 二选一全表统一：即时生效，保存条目后落盘）。
//   6. D11 旧缺陷（列选项输入触发未定义 setOptsTick）已随列选项输入重写修掉。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { columnToDef, computeTable, formatCellValue, normalizeActiveView, normalizeColumnGroups, normalizeViews, viewToJson } from '../../../../../shared/fields/table/index.ts';
import { useAppliedView } from './useAppliedView.ts';
import type { TableView } from '../../../../../shared/fields/table/index.ts';
import { useStore } from '../../../store.tsx';
import { reorderAt, useListDrag } from '../../listDrag/index.tsx';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { useFieldPeek } from '../../peek/route.ts';
import { Popover } from '../../ui/popover.tsx';
import type { PopoverAnchor } from '../../ui/popover.tsx';
import type { ControlProps } from '../types.ts';
import { TableGrid } from './grid.tsx';
import { RowMenu, TableToolbar, ViewMenu, ViewTabs } from './chrome.tsx';
import { FieldConfigPanel } from './fieldConfig.tsx';
import { FilterPanel } from './filterPanel.tsx';
import { SortPanel } from './sortPanel.tsx';
import { GroupPanel } from './groupPanel.tsx';
import { ViewSettingsPanel, RowHeightPanel, ColorPanel } from './viewPanels.tsx';
import { RecordPeek } from './recordPeek.tsx';
import { addOptionPatch, copyView, seedRowOf, uniqueViewId, uniqueViewName } from './viewOps.ts';
import './table.css';

type PanelKind = 'field' | 'fieldCard' | 'view' | 'filter' | 'group' | 'sort' | 'rowHeight' | 'color';
interface PanelState { kind: PanelKind; anchor: PopoverAnchor; idx?: number }
interface MenuState { anchor: PopoverAnchor; idx: number }

const EMPTY_DOC: Record<string, unknown> = {};
function rectAnchor(el: Element): PopoverAnchor {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, bottom: r.bottom, right: r.right };
}

export function TableControl({ def, value, onChange, ctx }: ControlProps) {
  const { ui } = useStore() as any;
  const mask = !!ui.mask;
  const rootRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState('');
  const [panel, setPanel] = useState<PanelState | null>(null);
  const [colMenu, setColMenu] = useState<MenuState | null>(null);
  const [rowMenu, setRowMenu] = useState<MenuState | null>(null);
  const [viewMenu, setViewMenu] = useState<{ anchor: PopoverAnchor } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [liveWidth, setLiveWidth] = useState<Record<string, number>>({});
  const [resizing, setResizing] = useState(false);
  const [recordIdx, setRecordIdx] = useState<number | null>(null);

  // Peek 子页走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达这个表格的记录详情。
  const [peekOpen, setPeekOpen] = useFieldPeek(String(def.key), ctx);
  const [peekMode, setPeekMode] = useState<PeekMode>(() => peekDefault('table', 'side'));

  const table = useMemo(() => computeTable(def, value), [def, value]);
  const cols: any[] = table.columns;
  const rawRows: any[] = useMemo(() => table.rows.map((r: any) => r.raw), [table]);
  const baseDoc: any = useMemo(() => (value && typeof value === 'object' && !Array.isArray(value) ? value : EMPTY_DOC), [value]);

  const views = useMemo<TableView[]>(() => normalizeViews(baseDoc.views, cols), [baseDoc.views, cols]);
  const activeId = normalizeActiveView(baseDoc.activeView, views);
  const view = views.find((v) => v.id === activeId) || views[0];
  const columnGroups = useMemo(() => normalizeColumnGroups(baseDoc.columnGroups, cols), [baseDoc.columnGroups, cols]);
  const applied = useAppliedView(table, view);
  const visibleCols = applied.columns;
  const summaryOn = table.summary !== false;

  /** 一次改动 = 一份完整的表格文档（列 / 行 / 视图 / 编组都在里面），视图配置显式写回（J2）。 */
  const commit = useCallback((patch: any = {}) => {
    const nextCols = patch.columns || table.columns.map((c: any) => columnToDef(c));
    const nextRows = patch.rows || table.rows.map((r: any) => r.raw);
    const nextViews: TableView[] = patch.views !== undefined ? patch.views : views;
    const nextGroups = patch.columnGroups !== undefined ? patch.columnGroups : columnGroups;
    const next: any = { ...baseDoc, v: 1, columns: nextCols, rows: nextRows, views: nextViews.map(viewToJson) };
    const wanted = patch.activeView !== undefined ? patch.activeView : activeId;
    next.activeView = next.views.some((v: any) => v.id === wanted) ? wanted : next.views[0].id;
    if (nextGroups.length) next.columnGroups = nextGroups;
    else delete next.columnGroups;
    onChange(next);
  }, [onChange, table, baseDoc, views, activeId, columnGroups]);

  const setView = (patch: Partial<TableView>) => {
    commit({ views: views.map((v) => (v.id === view.id ? { ...v, ...patch } : v)) });
  };
  const switchView = (id: string) => commit({ views, activeView: id });

  useEffect(() => {
    if (!pending) return;
    const el: any = rootRef.current?.querySelector(`[data-cell="${pending}"]`);
    if (el) {
      el.focus();
      if (el.select && el.type !== 'checkbox') el.select();
    }
    setPending('');
  }, [pending, rawRows.length]);

  // 深链打开 Peek 时默认选第一条；删行后把越界的选中行夹回来。
  useEffect(() => {
    if (peekOpen && recordIdx === null && table.rows.length) setRecordIdx(0);
    else if (recordIdx !== null && recordIdx >= table.rows.length) setRecordIdx(table.rows.length ? table.rows.length - 1 : null);
  }, [peekOpen, recordIdx, table.rows.length]);

  const closeMenus = () => { setPanel(null); setColMenu(null); setRowMenu(null); setViewMenu(null); };
  const saveAsView = () => { addView(); closeMenus(); };
  const togglePanel = (kind: PanelKind, e: { currentTarget: Element }, idx?: number) => {
    const anchor = rectAnchor(e.currentTarget);
    const same = panel && panel.kind === kind && panel.idx === idx;
    setColMenu(null); setRowMenu(null); setViewMenu(null);
    setPanel(same ? null : { kind, anchor, idx });
  };
  const openColCard = (idx: number, anchor: PopoverAnchor) => {
    setPanel(null); setRowMenu(null); setViewMenu(null);
    setColMenu((cur) => (cur && cur.idx === idx ? null : { idx, anchor }));
  };
  const openRowMenu = (idx: number, anchor: PopoverAnchor) => {
    setPanel(null); setColMenu(null); setViewMenu(null);
    setRowMenu((cur) => (cur && cur.idx === idx ? null : { idx, anchor }));
  };

  const setCell = (i: number, key: string, v: any) => commit({ rows: rawRows.map((r, idx) => (idx === i ? { ...r, [key]: v } : r)) });

  /** #209：查找或创建选项——把新选项加进列定义并选中它（同一次 commit，避免两次提交互相覆盖）。 */
  const addOptionAndSet = (rowIndex: number, key: string, label: string) => {
    const patch = addOptionPatch(cols, rawRows, rowIndex, key, label, columnToDef);
    if (patch) commit(patch);
  };

  const addRow = (at?: number) => {
    const pos = at === undefined ? rawRows.length : at;
    commit({ rows: [...rawRows.slice(0, pos), seedRowOf(cols), ...rawRows.slice(pos)] });
    return pos;
  };
  const duplicateRow = (i: number) => commit({ rows: [...rawRows.slice(0, i + 1), { ...rawRows[i] }, ...rawRows.slice(i + 1)] });
  const removeRow = (i: number) => commit({ rows: rawRows.filter((_: any, idx: number) => idx !== i) });
  const addRecord = () => {
    if (!cols.length) return;
    const at = addRow();
    setRecordIdx(at);
    setPeekOpen(true);
  };

  const rowDrag = useListDrag((from: number, insertAt: number) => {
    const next = reorderAt(rawRows, from, insertAt);
    if (next !== rawRows) commit({ rows: next });
  }, { axis: 'y' });
  const rowDragEnabled = !view.sorts.length && !view.group && !view.filter.conditions.length;

  const reorderColumns = (from: number, insertAt: number) => {
    const defs = cols.map(columnToDef);
    const next = reorderAt(defs, from, insertAt);
    if (next !== defs) commit({ columns: next });
  };
  const colDrag = useListDrag((fromVi: number, insertAtVi: number) => {
    const fromKey = visibleCols[fromVi]?.key;
    if (!fromKey) return;
    const fromG = cols.findIndex((c) => c.key === fromKey);
    const targetKey = insertAtVi < visibleCols.length ? visibleCols[insertAtVi].key : '';
    const targetG = targetKey ? cols.findIndex((c) => c.key === targetKey) : cols.length;
    reorderColumns(fromG, targetG);
  }, { axis: 'x' });

  const uniqueKey = (base: string) => {
    let key = base;
    let n = 2;
    while (cols.some((c) => c.key === key)) { key = `${base}${n}`; n += 1; }
    return key;
  };
  const newColumn = (label: string) => ({ key: uniqueKey(`col${cols.length + 1}`), label, type: 'text' });
  const addColumn = (label = `列${cols.length + 1}`) => {
    const defs = cols.map(columnToDef);
    defs.push(newColumn(label));
    commit({ columns: defs });
    return defs.length - 1;
  };
  const insertColumn = (at: number, label = `列${cols.length + 1}`) => {
    const pos = Math.max(0, Math.min(cols.length, at));
    const defs = cols.map(columnToDef);
    defs.splice(pos, 0, newColumn(label));
    commit({ columns: defs });
    return pos;
  };
  const duplicateColumn = (i: number) => {
    const src = cols[i];
    if (!src) return;
    const key = uniqueKey(`${src.key}Copy`);
    const defs = cols.map(columnToDef);
    defs.splice(i + 1, 0, { ...columnToDef(src), key, label: `${src.label} 副本` });
    commit({ columns: defs, rows: rawRows.map((r) => ({ ...r, [key]: r[src.key] })) });
  };
  const moveColumn = (i: number, dir: number) => {
    const j = i + dir;
    if (j < 0 || j >= cols.length) return;
    const defs = cols.map(columnToDef);
    [defs[i], defs[j]] = [defs[j], defs[i]];
    commit({ columns: defs });
  };
  const removeColumn = (i: number) => {
    const gone = cols[i];
    if (!gone) return;
    const key = gone.key;
    const defs = cols.filter((_: any, idx: number) => idx !== i).map(columnToDef);
    const rows = rawRows.map((r) => { const copy = { ...r }; delete copy[key]; return copy; });
    const nextViews = views.map((v) => {
      const colors: Record<string, Record<string, string>> = {};
      for (const [k, m] of Object.entries(v.colors)) if (k !== key) colors[k] = { ...m };
      return {
        ...v,
        hiddenFields: v.hiddenFields.filter((k) => k !== key),
        sorts: v.sorts.filter((s) => s.field !== key),
        filter: { ...v.filter, conditions: v.filter.conditions.filter((c) => c.field !== key) },
        group: v.group === key ? '' : v.group,
        colors,
      };
    });
    const groups = columnGroups.map((g) => ({ ...g, columns: g.columns.filter((k) => k !== key) })).filter((g) => g.columns.length);
    commit({ columns: defs, rows, views: nextViews, columnGroups: groups });
  };
  const patchColumn = (i: number, patch: any) => {
    const oldCol = cols[i];
    if (!oldCol) return;
    const oldKey = oldCol.key;
    const nextKey = patch.key === undefined ? oldKey : String(patch.key).trim();
    if (patch.key !== undefined && !nextKey) return;
    const defs = cols.map(columnToDef);
    defs[i] = { ...defs[i], ...patch, ...(patch.key !== undefined ? { key: nextKey } : {}) };
    const rows = nextKey !== oldKey
      ? rawRows.map((r) => {
          if (!(oldKey in r)) return r;
          const copy = { ...r };
          copy[nextKey] = copy[oldKey];
          delete copy[oldKey];
          return copy;
        })
      : rawRows;
    // 改列 key 时把视图 / 编组里按 key 的引用一起搬走，不留悬空引用（C10 / D5）。
    const nextViews = nextKey !== oldKey ? views.map((v) => {
      const colors: Record<string, Record<string, string>> = {};
      for (const [k, m] of Object.entries(v.colors)) colors[k === oldKey ? nextKey : k] = { ...m };
      return {
        ...v,
        hiddenFields: v.hiddenFields.map((k) => (k === oldKey ? nextKey : k)),
        sorts: v.sorts.map((s) => (s.field === oldKey ? { ...s, field: nextKey } : s)),
        filter: { ...v.filter, conditions: v.filter.conditions.map((c) => (c.field === oldKey ? { ...c, field: nextKey } : c)) },
        group: v.group === oldKey ? nextKey : v.group,
        colors,
      };
    }) : views;
    const groups = columnGroups.map((g) => ({ ...g, columns: g.columns.map((k) => (k === oldKey ? nextKey : k)) }));
    commit({ columns: defs, rows, views: nextViews, columnGroups: groups });
  };

  const setColumnWidth = (key: string, width: number | null) => {
    const defs = cols.map(columnToDef);
    const idx = defs.findIndex((c) => c.key === key);
    if (idx < 0) return;
    if (width === null) delete defs[idx].width;
    else defs[idx] = { ...defs[idx], width };
    commit({ columns: defs });
  };
  const onResizeStart = (e: ReactPointerEvent, c: any) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const th = (e.currentTarget as HTMLElement).closest('.tf-th') as HTMLElement | null;
    const startW = c.width || th?.getBoundingClientRect().width || 120;
    let last = Math.round(startW);
    setResizing(true);
    // 拖宽度把手时不能同时触发表头的 HTML5 拖列（同一颗鼠标按下）：先直接摘掉 draggable。
    th?.setAttribute('draggable', 'false');
    const onMove = (ev: PointerEvent) => {
      last = Math.max(60, Math.round(startW + ev.clientX - startX));
      setLiveWidth((prev) => ({ ...prev, [c.key]: last }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizing(false);
      th?.setAttribute('draggable', 'true');
      setLiveWidth((prev) => { const next = { ...prev }; delete next[c.key]; return next; });
      setColumnWidth(c.key, last);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const setSummary = (on: boolean) => {
    const next: any = { ...baseDoc, v: 1, columns: cols.map(columnToDef), rows: rawRows, views: views.map(viewToJson), activeView: activeId };
    if (on) {
      delete next.summary;
      if (Array.isArray(next.totals) && !next.totals.length) delete next.totals;
    } else next.summary = false;
    onChange(next);
  };

  const focusCell = (i: number, key: string) => {
    const el: any = rootRef.current?.querySelector(`[data-cell="${i}:${key}"]`);
    if (el) {
      el.focus();
      if (el.select && el.type !== 'checkbox' && el.type !== 'select') el.select();
    }
  };
  const enterFrom = (rowIndex: number, col: any) => {
    const list = applied.rows;
    const pos = list.findIndex((r) => r.index === rowIndex);
    const next = pos >= 0 ? list[pos + 1] : null;
    if (next) { focusCell(next.index, col.key); return; }
    const at = addRow();
    setPending(`${at}:${col.key}`);
  };
  const arrowFrom = (rowIndex: number, col: any, dir: number) => {
    const list = applied.rows;
    const pos = list.findIndex((r) => r.index === rowIndex);
    const next = list[pos + dir];
    if (next) focusCell(next.index, col.key);
  };

  const toggleHidden = (key: string) => {
    const hidden = view.hiddenFields.includes(key) ? view.hiddenFields.filter((k) => k !== key) : [...view.hiddenFields, key];
    setView({ hiddenFields: hidden });
  };

  const onGroupCreate = (key: string) => {
    let n = columnGroups.length + 1;
    let id = `g${n}`;
    while (columnGroups.some((g) => g.id === id)) { n += 1; id = `g${n}`; }
    let nameN = columnGroups.length + 1;
    while (columnGroups.some((g) => g.name === `编组 ${nameN}`)) nameN += 1;
    commit({ columnGroups: [...columnGroups, { id, name: `编组 ${nameN}`, columns: [key] }] });
  };
  const onGroupRemove = (id: string) => commit({ columnGroups: columnGroups.filter((g) => g.id !== id) });
  const onGroupRename = (id: string, name: string) => commit({ columnGroups: columnGroups.map((g) => (g.id === id ? { ...g, name } : g)) });

  const addView = () => {
    // 新视图默认复制当前视图配置（H4 写清：复制，不是空白）。
    const nv = copyView(view, uniqueViewId(views), uniqueViewName(views));
    commit({ views: [...views, nv], activeView: nv.id });
  };
  const duplicateView = (id: string) => {
    const src = views.find((v) => v.id === id);
    if (!src) return;
    const nv = copyView(src, uniqueViewId(views), `${src.name} 副本`);
    commit({ views: [...views, nv], activeView: nv.id });
  };
  const removeView = (id: string) => {
    if (views.length <= 1) return;
    const rest = views.filter((v) => v.id !== id);
    commit({ views: rest, activeView: rest.some((v) => v.id === activeId) ? activeId : rest[0].id });
  };
  const commitRename = () => {
    if (!renaming) return;
    const text = renaming.text.trim();
    if (text) commit({ views: views.map((v) => (v.id === renaming.id ? { ...v, name: text } : v)) });
    setRenaming(null);
  };

  const label = def.label || '表格';
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : '';
  const recRow = recordIdx !== null ? table.rows[recordIdx] : null;
  const firstCol = cols[0];
  const recTitle = recRow && firstCol ? (formatCellValue(firstCol.unit ? { ...firstCol, unit: '' } : firstCol, recRow.values[firstCol.key]) || '未命名记录') : '未命名记录';
  const filterCount = view.filter.conditions.length;
  const sortCount = view.sorts.length;
  const panelKind = panel?.kind === 'fieldCard' ? 'field' : panel?.kind;

  return (
    <div className="tablefield" ref={rootRef} data-tbl-table="">
      {/* 视图标签栏（H1 / H8：只有一个视图时也显示 + ＋） + 工具条（A2 八个入口） */}
      <ViewTabs
        views={views}
        activeId={activeId}
        renaming={renaming}
        menuOpen={!!viewMenu}
        onSwitch={switchView}
        onStartRename={(id, text) => { setRenaming({ id, text }); setViewMenu(null); }}
        onRenameText={(text) => setRenaming((cur) => (cur ? { ...cur, text } : cur))}
        onCommitRename={commitRename}
        onCancelRename={() => setRenaming(null)}
        onAdd={addView}
        onToggleMenu={(e) => { const a = rectAnchor(e.currentTarget); setPanel(null); setColMenu(null); setRowMenu(null); setViewMenu((cur) => (cur ? null : { anchor: a })); }}
      />
      <TableToolbar
        panelKind={panelKind}
        hasCols={cols.length > 0}
        filterCount={filterCount}
        sortCount={sortCount}
        groupActive={!!view.group}
        onAddRecord={addRecord}
        onAddRecordOnly={() => { addRow(); }}
        onToggle={(kind, e) => togglePanel(kind, e)}
      />

      <TableGrid
        rootRef={rootRef}
        cols={cols}
        visibleCols={visibleCols}
        view={view}
        table={table}
        applied={applied}
        mask={mask}
        liveWidth={liveWidth}
        collapsedGroups={collapsedGroups}
        onToggleGroup={(key) => setCollapsedGroups((m) => ({ ...m, [key]: !m[key] }))}
        colDrag={colDrag}
        rowDrag={rowDrag}
        rowDragEnabled={rowDragEnabled}
        resizing={resizing}
        onOpenColCard={openColCard}
        onOpenRowMenu={openRowMenu}
        onOpenRecord={(idx) => { setRecordIdx(idx); setPeekOpen(true); }}
        onResizeStart={onResizeStart}
        onResizeReset={(key) => setColumnWidth(key, null)}
        onSetCell={setCell}
        onAddOption={addOptionAndSet}
        onEnterFrom={enterFrom}
        onArrowFrom={arrowFrom}
        onAddRowClick={() => {
          const at = addRow();
          const first = cols.find((c) => !c.computed);
          if (first) setPending(`${at}:${first.key}`);
        }}
        onInsertAfter={(idx) => { addRow(idx + 1); }}
        onAddColumnClick={() => { addColumn('列1'); }}
      />

      {/* 公式错误（D8）：格子 #错误 + 底部最多 3 条 + 「另有 N 处」 */}
      {table.errors.length ? (
        <div className="tf-errors">
          {table.errors.slice(0, 3).map((e: any, k: number) => (
            <div key={k} className="hint bad">第 {e.row + 1} 行「{cols.find((c) => c.key === e.column)?.label || e.column}」：{e.message}</div>
          ))}
          {table.errors.length > 3 ? <div className="hint bad">另有 {table.errors.length - 3} 处</div> : null}
        </div>
      ) : null}

      {/* 字段配置浮层（一级列表 / 二级属性卡 / 三级类型列表） */}
      {panel && (panel.kind === 'field' || panel.kind === 'fieldCard') ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={262} className="tbl-fieldpop" label="字段配置">
          <FieldConfigPanel
            columns={cols}
            groups={columnGroups}
            hidden={view.hiddenFields}
            initialIdx={panel.kind === 'fieldCard' ? panel.idx ?? null : null}
            onClose={closeMenus}
            onPatchColumn={patchColumn}
            onMoveColumn={moveColumn}
            onInsertColumn={(at) => insertColumn(at)}
            onDuplicateColumn={duplicateColumn}
            onRemoveColumn={removeColumn}
            onReorderColumns={reorderColumns}
            onToggleHidden={toggleHidden}
            onAddColumn={() => addColumn()}
            onGroupCreate={onGroupCreate}
            onGroupRemove={onGroupRemove}
            onGroupRename={onGroupRename}
          />
        </Popover>
      ) : null}

      {panel && panel.kind === 'view' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={300} label="视图配置">
          <ViewSettingsPanel
            columns={cols}
            view={view}
            summaryOn={summaryOn}
            onSummary={setSummary}
            onPatchView={setView}
            onFilter={(next) => setView({ filter: next })}
            onSorts={(next) => setView({ sorts: next })}
            onGroup={(key) => setView({ group: key })}
            onHidden={(next) => setView({ hiddenFields: next })}
            onReorderColumns={reorderColumns}
            onClose={closeMenus}
          />
        </Popover>
      ) : null}

      {panel && panel.kind === 'filter' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={518} label="筛选">
          <FilterPanel columns={visibleCols} filter={view.filter} onChange={(next) => setView({ filter: next })} onSaveAsView={saveAsView} onClose={closeMenus} />
        </Popover>
      ) : null}

      {panel && panel.kind === 'sort' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={518} label="排序">
          <SortPanel columns={visibleCols} sorts={view.sorts} autoSort={view.autoSort} onChange={(next) => setView({ sorts: next })} onAutoSort={(autoSort) => setView({ autoSort })} onSaveAsView={saveAsView} onClose={closeMenus} />
        </Popover>
      ) : null}

      {panel && panel.kind === 'group' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={518} label="分组">
          <GroupPanel columns={cols} group={view.group} groupDir={view.groupDir} onChange={(key) => setView({ group: key })} onChangeDir={(groupDir) => setView({ groupDir })} onSaveAsView={saveAsView} onClose={closeMenus} />
        </Popover>
      ) : null}

      {panel && panel.kind === 'rowHeight' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={120} label="行高">
          <RowHeightPanel value={view.rowHeight} onChange={(rowHeight) => setView({ rowHeight })} onClose={closeMenus} />
        </Popover>
      ) : null}

      {panel && panel.kind === 'color' ? (
        <Popover anchor={panel.anchor} onClose={closeMenus} width={518} label="填色">
          <ColorPanel columns={cols} colors={view.colors} onChange={(colors) => setView({ colors })} onClose={closeMenus} />
        </Popover>
      ) : null}

      {/* 表头 ⋯：直接打开该列属性卡（与字段配置二级卡同一张，C1） */}
      {colMenu ? (() => {
        const c = cols[colMenu.idx];
        if (!c) return null;
        return (
          <Popover anchor={colMenu.anchor} onClose={closeMenus} width={262} className="tbl-fieldpop" label="列属性">
            <FieldConfigPanel
              columns={cols}
              groups={columnGroups}
              hidden={view.hiddenFields}
              initialIdx={colMenu.idx}
              onClose={closeMenus}
              onPatchColumn={patchColumn}
              onMoveColumn={moveColumn}
              onInsertColumn={(at) => insertColumn(at)}
              onDuplicateColumn={duplicateColumn}
              onRemoveColumn={removeColumn}
              onReorderColumns={reorderColumns}
              onToggleHidden={toggleHidden}
              onAddColumn={() => addColumn()}
              onGroupCreate={onGroupCreate}
              onGroupRemove={onGroupRemove}
              onGroupRename={onGroupRename}
            />
          </Popover>
        );
      })() : null}

      {/* 行菜单（D6 六项中的插入 / 复制 / 删除 + I1 打开记录） */}
      {rowMenu ? (
        <Popover anchor={rowMenu.anchor} onClose={closeMenus} width={200} label="行操作">
          <RowMenu
            onOpenRecord={() => { const idx = rowMenu.idx; closeMenus(); setRecordIdx(idx); setPeekOpen(true); }}
            onInsertBefore={() => { addRow(rowMenu.idx); closeMenus(); }}
            onInsertAfter={() => { addRow(rowMenu.idx + 1); closeMenus(); }}
            onDuplicate={() => { duplicateRow(rowMenu.idx); closeMenus(); }}
            onRemove={() => { removeRow(rowMenu.idx); closeMenus(); }}
          />
        </Popover>
      ) : null}

      {/* 视图 ⋯ 菜单（H4：重命名 / 复制 / 删除） */}
      {viewMenu ? (
        <Popover anchor={viewMenu.anchor} onClose={closeMenus} width={200} label="视图操作">
          <ViewMenu
            canDelete={views.length > 1}
            onRename={() => { setRenaming({ id: view.id, text: view.name }); closeMenus(); }}
            onDuplicate={() => { duplicateView(view.id); closeMenus(); }}
            onDelete={() => { removeView(view.id); closeMenus(); }}
          />
        </Popover>
      ) : null}

      {/* 记录详情：Peek 子页（侧边 / 居中 / 整页），一条记录按字段纵向列出的列视图（I 节） */}
      {peekOpen ? (
        <RecordPeek
          label={label}
          recTitle={recTitle}
          recordIdx={recordIdx}
          rowCount={table.rows.length}
          entryId={entryId}
          entryTitle={entryTitle}
          defKey={String(def.key)}
          defLabel={String(def.label || '')}
          defSensitive={def.sensitive === true}
          value={value}
          mode={peekMode}
          onMode={setPeekMode}
          onClose={() => setPeekOpen(false)}
          table={table}
          columns={visibleCols}
          colors={view.colors}
          mask={mask}
          onCell={setCell}
          onAddOption={addOptionAndSet}
          onAddField={() => { addColumn(); }}
        />
      ) : null}
    </div>
  );
}
