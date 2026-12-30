// 视图增删改的纯辅助（H4）：新 id / 新名字唯一化、复制视图配置（深拷贝 filter / sorts / hidden / colors）。
import type { TableView } from '../../../../../shared/fields/table/index.ts';

export function uniqueViewId(views: TableView[]): string {
  let n = views.length + 1;
  while (views.some((v) => v.id === `v${n}`)) n += 1;
  return `v${n}`;
}

export function uniqueViewName(views: TableView[]): string {
  let n = views.length + 1;
  while (views.some((v) => v.name === `视图 ${n}`)) n += 1;
  return `视图 ${n}`;
}

/** 复制一份视图配置（新 id / 新名字）；filter / sorts / hiddenFields / colors 全部深拷贝。 */
export function copyView(src: TableView, id: string, name: string): TableView {
  return {
    ...src,
    id,
    name,
    filter: { logic: src.filter.logic, conditions: src.filter.conditions.map((c) => ({ ...c })) },
    sorts: src.sorts.map((s) => ({ ...s })),
    hiddenFields: [...src.hiddenFields],
    colors: Object.fromEntries(Object.entries(src.colors).map(([k, m]) => [k, { ...m }])),
  };
}

/** 新增行的初始值：按列的 default 预填（没有默认值的列留空；计算列跳过）。 */
export function seedRowOf(cols: any[]): Record<string, any> {
  const seed: Record<string, any> = {};
  for (const c of cols) {
    if (c.computed) continue;
    if (c.default !== undefined && c.default !== null) seed[c.key] = c.default;
  }
  return seed;
}

/** 查找或创建选项（#209）：把新选项加进列定义，并把该格设成它——同一次 commit 返回。 */
export function addOptionPatch(
  cols: any[],
  rawRows: any[],
  rowIndex: number,
  key: string,
  label: string,
  columnToDef: (c: any) => any,
): { columns: any[]; rows: any[] } | null {
  const gi = cols.findIndex((c) => c.key === key);
  if (gi < 0) return null;
  const opts: string[] = cols[gi].options || [];
  const defs = cols.map(columnToDef);
  defs[gi] = { ...defs[gi], options: opts.includes(label) ? opts : [...opts, label] };
  const rows = rawRows.map((r, idx) => (idx === rowIndex ? { ...r, [key]: label } : r));
  return { columns: defs, rows };
}
