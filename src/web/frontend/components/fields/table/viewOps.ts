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
