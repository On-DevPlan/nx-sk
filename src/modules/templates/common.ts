// 条目模板（template）服务层的公共底座：定位、计数、摘要。
import { notFound } from '../../core/errors.ts';
import { findTemplate, templateNames } from '../../core/fields.ts';
import { normalizeDefTree } from '../../shared/defTree.ts';
import type { Store, StoreTemplate } from '../../core/store.ts';

export function mustFind(store: Store, ref: unknown): StoreTemplate {
  const s = findTemplate(store, ref);
  if (!s) throw notFound(`找不到条目模板: ${ref} —— 现有: ${templateNames(store)}`);
  return s;
}

function countEntries(store: Store, id: string): number {
  return store.entries.filter((e) => e.template === id).length;
}

/** summarize 的入参：读侧只用到这些键（草稿在补时间戳前也能直接摘要）。 */
export interface TemplateSummaryInput {
  id: string;
  title: string;
  description: string;
  order: number;
  template: string | null;
  titleLabel: string;
  tags?: string[];
  fields: Array<{ key: string; type?: string; keys?: unknown }>;
}

/**
 * 字段字典的**读侧形状**（v13）：一棵摊平的种子树。
 *
 * 输出顺序 = 树的 DFS（容器行在前，成员紧跟）；每一项自带 `kind`（container/field）、
 * `parent`（归属容器 key）、`sort`（兄弟序）、容器行带 `props`（layout/title/collapsed）。
 * 不再有派生的 `group` 与 `keys`——归属与顺序就住在行上，只有这一份。
 */
export function fieldListOf(fields: Array<{ key: string; type?: string; kind?: string; parent?: string | null; sort?: number; props?: Record<string, unknown> }>): Array<Record<string, unknown>> {
  // v13：读侧就是树本身——normalizeDefTree 保证 DFS 顺序（容器在前、成员紧跟）
  // 与 kind/parent/sort 齐全；不再派生 group / keys。
  return normalizeDefTree(fields as never) as unknown as Array<Record<string, unknown>>;
}

export function summarize(store: Store, s: TemplateSummaryInput) {
  // 0.42：分组数不再读 `template.groups`（那份结构已经不存在）——
  // v13：顶层容器 = parent 为空的容器行；字段数只算叶子（容器不是字段）。
  const roots = (s.fields as Array<{ kind?: string; type?: string; parent?: string | null }>)
    .filter((f) => (f.kind === 'container' || f.type === 'container') && !f.parent).length;
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    order: s.order,
    template: s.template,
    blank: (s as { blank?: boolean }).blank === true,
    titleLabel: s.titleLabel,
    tags: (s.tags || []).map(String),
    groups: roots,
    fields: (s.fields as Array<{ kind?: string; type?: string }>).filter((f) => f.kind !== 'container' && f.type !== 'container').length,
    entries: countEntries(store, s.id),
  };
}

