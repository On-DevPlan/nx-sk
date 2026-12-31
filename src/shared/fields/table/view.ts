// 表格字段的视图引擎（纯函数）：筛选 → 分组 → 组内排序。
//
// 一条口径（E6）：**先按筛选条件过行，再按分组列分段，段内按排序条件排**；
// 表尾统计也按筛选后的可见行算（E4）。排序只影响展示，不改 rows 的落盘顺序（D5）。
//
// 视图配置全部是 plain JSON，存在 table 值里（`views` / `activeView`）：
//   { id, name, type: 'grid', filter: { logic, conditions }, sorts: [{ field, dir }],
//     group: '<列 key 或空>', groupDir: 'asc|desc', autoSort: boolean, hiddenFields: ['列 key'],
//     rowHeight: 'short|medium|tall|extra'（低 / 中等 / 高 / 超高）,
//     colors: { [列 key]: { [选项值]: '<token 名>' } } }
//
// 列顺序只有一份真相：doc.columns 的顺序；视图只记**隐藏**了哪些列（G5：与表头拖拽共用一份列序）。
import { FormulaError, isPlainRow } from './formula.ts';
import type { JsonRow } from './formula.ts';
import { computeTotals } from './compute.ts';
import type { ComputedRow, ComputedTable, ComputedTotal } from './compute.ts';
import type { NormColumn } from './schema.ts';

// #214 照飞书实时版：四档 低 / 中等 / 高 / 超高，默认「低」（32px）。
export const ROW_HEIGHTS = ['short', 'medium', 'tall', 'extra'] as const;
export type RowHeight = (typeof ROW_HEIGHTS)[number];
export const ROW_HEIGHT_LABELS: Record<string, string> = { short: '低', medium: '中等', tall: '高', extra: '超高' };

/** 填色可选色：全部由既有设计 token 派生，不引入新色板（G8）。 */
export const COLOR_TOKENS = ['blue', 'gray', 'red'] as const;
export const COLOR_LABELS: Record<string, string> = { blue: '蓝', gray: '灰', red: '红' };

export const FILTER_OPS = [
  'contains', 'notContains', 'equals', 'notEquals',
  'gt', 'gte', 'lt', 'lte',
  'is', 'isNot', 'before', 'after',
  'hasAny', 'hasNone',
  'isEmpty', 'isNotEmpty',
] as const;

export const OP_LABELS: Record<string, string> = {
  contains: '包含', notContains: '不包含', equals: '是', notEquals: '不是',
  gt: '>', gte: '≥', lt: '<', lte: '≤',
  is: '是', isNot: '不是', before: '早于', after: '晚于',
  hasAny: '包含任一', hasNone: '不包含',
  isEmpty: '为空', isNotEmpty: '非空',
};

/** 每种列类型可用的操作符（E2）。计算列按它声明的 type 走。 */
export function opsForType(type: string): string[] {
  switch (type) {
    case 'number':
      return ['equals', 'notEquals', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'];
    case 'select':
      return ['is', 'isNot', 'isEmpty', 'isNotEmpty'];
    case 'tags':
      return ['hasAny', 'hasNone', 'isEmpty', 'isNotEmpty'];
    case 'bool':
      return ['is'];
    case 'date':
    case 'month':
      return ['is', 'before', 'after', 'isEmpty', 'isNotEmpty'];
    default:
      return ['contains', 'notContains', 'equals', 'notEquals', 'isEmpty', 'isNotEmpty'];
  }
}

/** 排序方向按列类型出文案（D2：数字 0→9、文本 A→Z、日期 早→晚）。 */
export function dirLabels(type: string): [string, string] {
  if (type === 'number') return ['0→9', '9→0'];
  if (type === 'date' || type === 'month') return ['早→晚', '晚→早'];
  return ['A→Z', 'Z→A'];
}

export interface FilterCondition { field: string; op: string; value: unknown }
export interface TableFilter { logic: 'and' | 'or'; conditions: FilterCondition[] }
export interface SortCondition { field: string; dir: 'asc' | 'desc' }

export interface TableView {
  id: string;
  name: string;
  type: 'grid';
  filter: TableFilter;
  sorts: SortCondition[];
  /** 自动排序：改值后立刻按排序条件重排（#214 照飞书排序面板开关）；关 = 保持当前行序，直到排序条件变化 */
  autoSort: boolean;
  group: string;
  groupDir: 'asc' | 'desc';
  hiddenFields: string[];
  rowHeight: RowHeight;
  colors: Record<string, Record<string, string>>;
}

export const DEFAULT_ROW_HEIGHT: RowHeight = 'short';

export function defaultView(_columns: Array<{ key: string }>, id = 'v1', name = '视图 1'): TableView {
  return {
    id, name, type: 'grid',
    filter: { logic: 'and', conditions: [] },
    sorts: [],
    autoSort: true,
    group: '',
    groupDir: 'asc',
    hiddenFields: [],
    rowHeight: DEFAULT_ROW_HEIGHT,
    colors: {},
  };
}

/** 把任何来源的 view 整理成完整形状；结构性错误（不是对象）记为 dropped 由调用方决定。 */
function cleanView(raw: unknown, columns: Array<{ key: string }>, fallbackId: string, fallbackName: string): TableView | null {
  if (!isPlainRow(raw)) return null;
  const keys = new Set(columns.map((c) => c.key));
  const id = String(raw.id || fallbackId).trim() || fallbackId;
  const name = String(raw.name || fallbackName).trim() || fallbackName;
  const logic = isPlainRow(raw.filter) && raw.filter.logic === 'or' ? 'or' : 'and';
  const conditions: FilterCondition[] = [];
  if (isPlainRow(raw.filter) && Array.isArray(raw.filter.conditions)) {
    for (const c of raw.filter.conditions) {
      if (!isPlainRow(c)) continue;
      const field = String(c.field || '');
      const op = String(c.op || '');
      if (!keys.has(field) || !FILTER_OPS.includes(op as (typeof FILTER_OPS)[number])) continue;
      conditions.push({ field, op, value: c.value === undefined ? '' : c.value });
    }
  }
  const sorts: SortCondition[] = [];
  const seenSort = new Set<string>();
  if (Array.isArray(raw.sorts)) {
    for (const s of raw.sorts) {
      if (!isPlainRow(s)) continue;
      const field = String(s.field || '');
      if (!keys.has(field) || seenSort.has(field)) continue;
      seenSort.add(field);
      sorts.push({ field, dir: s.dir === 'desc' ? 'desc' : 'asc' });
    }
  }
  const autoSort = raw.autoSort !== false;
  const group = String(raw.group || '');
  const groupDir = raw.groupDir === 'desc' ? 'desc' : 'asc';
  const hiddenFields: string[] = [];
  const seenHidden = new Set<string>();
  if (Array.isArray(raw.hiddenFields)) {
    for (const k of raw.hiddenFields) {
      const key = String(k);
      if (keys.has(key) && !seenHidden.has(key)) { seenHidden.add(key); hiddenFields.push(key); }
    }
  }
  // 旧视图（#214 之前保存，没有 autoSort / groupDir 键）的三档里默认 'medium' 就是 32px 矮行，
  // 迁移到新四档时映射成 'short'（低 32px），视觉不变；旧 'tall' 仍为 'tall'（高）。
  const rawRh = String(raw.rowHeight);
  const legacyRh = raw.autoSort === undefined && raw.groupDir === undefined;
  let rowHeight: RowHeight = (ROW_HEIGHTS as readonly string[]).includes(rawRh)
    ? (rawRh as RowHeight) : DEFAULT_ROW_HEIGHT;
  if (legacyRh && rawRh === 'medium') rowHeight = 'short';
  const colors: Record<string, Record<string, string>> = {};
  if (isPlainRow(raw.colors)) {
    for (const [colKey, map] of Object.entries(raw.colors)) {
      if (!keys.has(colKey) || !isPlainRow(map)) continue;
      const out: Record<string, string> = {};
      for (const [opt, token] of Object.entries(map)) {
        if ((COLOR_TOKENS as readonly string[]).includes(String(token))) out[opt] = String(token);
      }
      if (Object.keys(out).length) colors[colKey] = out;
    }
  }
  return {
    id, name, type: 'grid',
    filter: { logic, conditions },
    sorts,
    autoSort,
    group: keys.has(group) ? group : '',
    groupDir,
    hiddenFields,
    rowHeight,
    colors,
  };
}

/** 宽松归一（读路径）：旧值没有 views 时补一个默认视图；非法项降级/丢弃。 */
export function normalizeViews(raw: unknown, columns: Array<{ key: string }>): TableView[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: TableView[] = [];
  const used = new Set<string>();
  for (let i = 0; i < list.length; i += 1) {
    const v = cleanView(list[i], columns, `v${i + 1}`, `视图 ${i + 1}`);
    if (!v) continue;
    let id = v.id;
    let n = 2;
    while (used.has(id)) { id = `${v.id}${n}`; n += 1; }
    used.add(id);
    out.push({ ...v, id });
  }
  return out.length ? out : [defaultView(columns)];
}

/** 严格校验（写入路径）：views 必须是数组且至少一个视图；未知列/操作符等按「降级」处理。 */
export function sanitizeViews(raw: unknown, columns: Array<{ key: string }>, { where = '表格' }: { where?: string } = {}): TableView[] {
  if (!Array.isArray(raw)) throw new FormulaError(`${where}的 views 必须是数组`);
  if (!raw.length) throw new FormulaError(`${where}的 views 至少要有一个视图`);
  const out = normalizeViews(raw, columns);
  return out;
}

/** 选中的视图 id：不存在的 activeView 落回第一个视图。 */
export function normalizeActiveView(raw: unknown, views: TableView[]): string {
  const id = String(raw ?? '');
  return views.some((v) => v.id === id) ? id : views[0].id;
}

/** 写入前把视图整理成纯 JSON（无 undefined）。 */
export function viewToJson(view: TableView): JsonRow {
  return {
    id: view.id, name: view.name, type: 'grid',
    filter: { logic: view.filter.logic, conditions: view.filter.conditions.map((c) => ({ field: c.field, op: c.op, value: c.value })) },
    sorts: view.sorts.map((s) => ({ field: s.field, dir: s.dir })),
    autoSort: view.autoSort,
    group: view.group,
    groupDir: view.groupDir,
    hiddenFields: [...view.hiddenFields],
    rowHeight: view.rowHeight,
    colors: Object.fromEntries(Object.entries(view.colors).map(([k, m]) => [k, { ...m }])),
  };
}

// ── 字段编组（字段配置列表里的缩进分组；纯展示组织，不影响数据） ──

export interface ColumnGroup { id: string; name: string; columns: string[] }

export function normalizeColumnGroups(raw: unknown, columns: Array<{ key: string }>): ColumnGroup[] {
  const keys = new Set(columns.map((c) => c.key));
  if (!Array.isArray(raw)) return [];
  const used = new Set<string>();
  const out: ColumnGroup[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const g = raw[i];
    if (!isPlainRow(g)) continue;
    let id = String(g.id || `g${i + 1}`).trim() || `g${i + 1}`;
    let n = 2;
    while (used.has(id)) { id = `${g.id || `g${i + 1}`}${n}`; n += 1; }
    used.add(id);
    const cols: string[] = [];
    if (Array.isArray(g.columns)) {
      for (const k of g.columns) {
        const key = String(k);
        if (keys.has(key) && !used.has(`col:${key}`) && !cols.includes(key)) { cols.push(key); used.add(`col:${key}`); }
      }
    }
    if (!cols.length) continue;
    out.push({ id, name: String(g.name || `编组 ${out.length + 1}`), columns: cols });
  }
  return out;
}

export function sanitizeColumnGroups(raw: unknown, columns: Array<{ key: string }>, { where = '表格' }: { where?: string } = {}): ColumnGroup[] {
  if (!Array.isArray(raw)) throw new FormulaError(`${where}的 columnGroups 必须是数组`);
  return normalizeColumnGroups(raw, columns);
}

// ── 筛选 ──

const isBlank = (v: unknown): boolean => v === null || v === undefined || v === ''
  || (Array.isArray(v) && v.length === 0) || (typeof v === 'number' && !Number.isFinite(v));

/** 条件值强转成和单元格同一个口径（数字/勾选/多选）。 */
function condValue(col: NormColumn | undefined, raw: unknown): unknown {
  if (col?.type === 'number') {
    if (typeof raw === 'number') return raw;
    const s = String(raw ?? '').trim();
    if (!s) return null;
    const n = Number(s.replace(/[,，\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (col?.type === 'bool') {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw ?? '').trim().toLowerCase();
    return ['是', 'true', '1', 'yes', 'y'].includes(s);
  }
  if (col?.type === 'tags') {
    if (Array.isArray(raw)) return raw.map(String);
    return String(raw ?? '').split(/[,，、;；\s]+/).map((x) => x.trim()).filter(Boolean);
  }
  return raw === null || raw === undefined ? '' : String(raw);
}

function matchCondition(col: NormColumn | undefined, cell: unknown, op: string, rawVal: unknown): boolean {
  const type = col?.type || 'text';
  if (op === 'isEmpty') return isBlank(cell);
  if (op === 'isNotEmpty') return !isBlank(cell);
  const val = condValue(col, rawVal);
  if (type === 'number') {
    const a = typeof cell === 'number' && Number.isFinite(cell) ? cell : Number(cell);
    if (cell === null || cell === undefined || cell === '' || !Number.isFinite(a)) return false;
    const b = typeof val === 'number' && Number.isFinite(val) ? val : NaN;
    if (!Number.isFinite(b)) return true;
    if (op === 'equals' || op === 'is') return a === b;
    if (op === 'notEquals' || op === 'isNot') return a !== b;
    if (op === 'gt') return a > b;
    if (op === 'gte') return a >= b;
    if (op === 'lt') return a < b;
    if (op === 'lte') return a <= b;
    return true;
  }
  if (type === 'bool') {
    if (isBlank(cell)) return false;
    const b = typeof cell === 'boolean' ? cell : String(cell);
    return b === val;
  }
  if (type === 'tags') {
    const list = Array.isArray(cell) ? cell.map(String) : (isBlank(cell) ? [] : String(cell).split(/[,，、;；\s]+/));
    const want = Array.isArray(val) ? val.map(String) : [];
    if (op === 'hasAny') return want.length ? want.some((x) => list.includes(x)) : true;
    if (op === 'hasNone') return want.length ? want.every((x) => !list.includes(x)) : true;
    if (op === 'contains' || op === 'hasAny') return list.join('、').includes(String(val ?? ''));
    if (op === 'notContains') return !list.join('、').includes(String(val ?? ''));
    if (op === 'is' || op === 'equals') return list.includes(String(val ?? ''));
    if (op === 'isNot' || op === 'notEquals') return !list.includes(String(val ?? ''));
    return true;
  }
  const s = isBlank(cell) ? '' : String(cell);
  const v = String(val ?? '');
  const a = s.toLowerCase();
  const b = v.toLowerCase();
  if (op === 'contains') return b === '' ? true : a.includes(b);
  if (op === 'notContains') return b === '' ? true : !a.includes(b);
  if (op === 'equals' || op === 'is') return a === b;
  if (op === 'notEquals' || op === 'isNot') return a !== b;
  if (op === 'before') return a !== '' && a < b;
  if (op === 'after') return a !== '' && a > b;
  return true;
}

export function rowMatchesFilter(row: ComputedRow, filter: TableFilter, colMap: Map<string, NormColumn>): boolean {
  const conds = filter.conditions;
  if (!conds.length) return true;
  const test = (c: FilterCondition) => matchCondition(colMap.get(c.field), row.values[c.field], c.op, c.value);
  return filter.logic === 'or' ? conds.some(test) : conds.every(test);
}

// ── 排序 ──

function sortValue(col: NormColumn | undefined, v: unknown): unknown {
  if (isBlank(v)) return null;
  if (col?.type === 'number') {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (col?.type === 'bool') return v === true ? 1 : 0;
  if (col?.type === 'select') {
    const idx = col.options.indexOf(String(v));
    return idx >= 0 ? idx : col.options.length;
  }
  if (col?.type === 'tags') return Array.isArray(v) ? v.join('、') : String(v);
  return String(v);
}

function compareCells(col: NormColumn | undefined, a: unknown, b: unknown): number {
  const x = sortValue(col, a);
  const y = sortValue(col, b);
  if (x === null && y === null) return 0;
  if (x === null) return 1; // 空值总在最后（J8）
  if (y === null) return -1;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return String(x).localeCompare(String(y), 'zh-Hans-CN');
}

export function sortRows(rows: ComputedRow[], sorts: SortCondition[], colMap: Map<string, NormColumn>): ComputedRow[] {
  const active = sorts.filter((s) => colMap.has(s.field));
  if (!active.length) return rows;
  return [...rows].sort((a, b) => {
    for (const s of active) {
      const col = colMap.get(s.field);
      const c = compareCells(col, a.values[s.field], b.values[s.field]);
      if (c !== 0) return s.dir === 'desc' && !isBlank(a.values[s.field]) && !isBlank(b.values[s.field]) ? -c : c;
    }
    return a.index - b.index; // 稳定：退回原始顺序
  });
}

// ── 分组 ──

export function isGroupable(col: NormColumn | undefined | null): boolean {
  return !!col && !col.computed && (col.type === 'select' || col.type === 'bool');
}

export interface RowGroup { key: string; value: unknown; label: string; rows: ComputedRow[] }

export function groupRows(rows: ComputedRow[], groupKey: string, colMap: Map<string, NormColumn>, dir: 'asc' | 'desc' = 'asc'): RowGroup[] | null {
  if (!groupKey) return null;
  const col = colMap.get(groupKey);
  if (!isGroupable(col)) return null;
  const buckets = new Map<string, RowGroup>();
  const order: string[] = [];
  const push = (key: string, value: unknown, label: string, row: ComputedRow) => {
    if (!buckets.has(key)) { buckets.set(key, { key, value, label, rows: [] }); order.push(key); }
    buckets.get(key)!.rows.push(row);
  };
  // 预设顺序：select 跟 options 走，bool 是→否，空值最后
  if (col!.type === 'select') {
    for (const opt of col!.options) buckets.set(`s:${opt}`, { key: `s:${opt}`, value: opt, label: opt, rows: [] });
    buckets.set('empty', { key: 'empty', value: null, label: '（空）', rows: [] });
  } else {
    buckets.set('b:true', { key: 'b:true', value: true, label: '是', rows: [] });
    buckets.set('b:false', { key: 'b:false', value: false, label: '否', rows: [] });
    buckets.set('empty', { key: 'empty', value: null, label: '（空）', rows: [] });
  }
  // #214：选项倒序（飞书分组面板「选项顺序 / 选项倒序」）——预设桶反序，空值桶仍排最后
  const presetAll = [...buckets.keys()];
  const preset = dir === 'desc'
    ? [...presetAll.filter((k) => k !== 'empty').reverse(), ...presetAll.filter((k) => k === 'empty')]
    : presetAll;
  for (const row of rows) {
    const v = row.values[groupKey];
    if (isBlank(v)) { push('empty', null, '（空）', row); continue; }
    if (col!.type === 'bool') {
      const b = v === true || v === 'true' || v === '是' || v === 1;
      push(`b:${b}`, b, b ? '是' : '否', row);
    } else {
      push(`s:${String(v)}`, String(v), String(v), row);
    }
  }
  // 不在 options 里的旧值桶排在（空）之前，空值桶恒最后（#214 评审实测修正）
  const unknown = order.filter((k) => !preset.includes(k));
  const keys = [
    ...preset.filter((k) => k !== 'empty' && buckets.get(k)!.rows.length > 0),
    ...unknown,
    ...(buckets.get('empty')!.rows.length > 0 ? ['empty'] : []),
  ];
  const seen = new Set<string>();
  const out: RowGroup[] = [];
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    const g = buckets.get(k)!;
    if (g.rows.length) out.push(g);
  }
  return out;
}

export interface AppliedView {
  columns: NormColumn[];
  /** 筛选 + 排序后的可见行（未分组时的主轴；分组时 = 各组依序摊平，UI 用 groups 渲染组头） */
  rows: ComputedRow[];
  groups: RowGroup[] | null;
  totals: ComputedTotal[];
  hiddenCount: number;
}

/**
 * 视图引擎唯一入口：doc（computeTable 的现算结果）+ view → 可见列 / 可见行 / 分组 / 表尾统计。
 * 顺序写死：筛选 → 分组 → 组内排序（E6）。
 */
export function applyView(table: ComputedTable, view: TableView): AppliedView {
  const colMap = new Map<string, NormColumn>(table.columns.map((c) => [c.key, c]));
  const hidden = new Set(view.hiddenFields);
  const columns = table.columns.filter((c) => !hidden.has(c.key));
  let rows = table.rows.filter((r) => rowMatchesFilter(r, view.filter, colMap));
  rows = sortRows(rows, view.sorts, colMap);
  const groups = groupRows(rows, view.group, colMap, view.groupDir);
  const flat = groups ? groups.flatMap((g) => g.rows) : rows;
  // #214：面板不再有「单位」编辑——UI 合计文本不带 unit（CLI 的 computeTable 仍保留旧值行为）
  const uiCols = table.columns.map((c) => (c.unit ? { ...c, unit: '' } : c));
  const uiDeclaredTotals = Array.isArray(table.declaredTotals)
    ? table.declaredTotals.map((t: any) => (t && t.unit ? { ...t, unit: '' } : t))
    : table.declaredTotals;
  const totals = computeTotals({ summary: table.summary, totals: uiDeclaredTotals } as any, uiCols as any, flat.map((r) => r.values as JsonRow));
  return { columns, rows: flat, groups, totals, hiddenCount: hidden.size };
}

export { isPlainRow };
