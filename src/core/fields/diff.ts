// 条目模板结构对比与合并（v13）：模板字典与条目模板字典都是**结构树**。
//
// 字段漂移只比字段自身属性（归属是结构，不由单条定义表达）；
// 模板增量合并按树补：缺的节点带上模板里的 parent/sort 插进来，容器与成员自然成形。
import type { FieldDef } from '../../shared/fields/types.ts';
import {
  defsToTree, normalizeDefTree, type DefNode,
} from '../../shared/defTree.ts';
import type { StoreTemplate } from '../store.ts';
import type { FieldTemplateDef } from './templates.ts';
import { templateFieldDefs } from './templates.ts';

/** 由字段字典推导面板分组（容器 + 直接成员），供 render/面板用（读侧投影）。 */
export function groupFields(fields: readonly FieldDef[] | null | undefined) {
  // 入参可能是旧的作者态（字段带 group 属性）——先归一再摊树。
  const list = normalizeDefTree((fields || []) as unknown as DefNode[]);
  const tree = defsToTree(list);
  return tree.filter((r) => r.kind === 'container').map((r) => ({
    id: r.key,
    title: String(r.props.title || r.label || r.key),
    fields: tree.filter((x) => x.parent === r.key),
  }));
}

/** 字段所属容器的 key（不在任何容器里 = undefined）。 */
export function groupKeyOf(fields: readonly FieldDef[] | null | undefined, key: string): string | undefined {
  const hit = (fields || []).find((f) => String(f.key) === String(key)) as DefNode | undefined;
  return hit?.parent ? String(hit.parent) : undefined;
}

/**
 * 同一 key 的字段在「条目模板 vs 模板」之间哪些属性不同；空数组 = 定义一致。
 *
 * 比较前先**归一**：`fill` 缺省就是 `normal`，`options`/`maxItems` 缺失与空值等价。
 * 归属（parent）与成员关系不进这里——它们是结构，不是单条定义的属性。
 */
const FIELD_CMP_KEYS = ['label', 'type', 'hint', 'options', 'maxItems', 'sensitive', 'fill', 'fields', 'columns', 'totals'];

/** 字段比较用的读取侧形状（只声明参与漂移对比的键）。 */
interface LooseField {
  key?: unknown;
  label?: unknown;
  type?: unknown;
  hint?: unknown;
  options?: unknown;
  maxItems?: unknown;
  sensitive?: unknown;
  fill?: unknown;
  fields?: unknown;
  columns?: unknown;
  totals?: unknown;
}

function normalizedFieldDef(f: LooseField | null | undefined): Record<string, unknown> {
  const options = f?.options;
  const maxItems = f?.maxItems;
  const fields = f?.fields;
  const columns = f?.columns;
  const totals = f?.totals;
  return {
    label: String(f?.label ?? f?.key ?? ''),
    type: f?.type || 'text',
    hint: f?.hint ? String(f.hint) : '',
    options: Array.isArray(options) ? options.map(String) : [],
    maxItems: Number.isFinite(maxItems) ? maxItems : null,
    sensitive: f?.sensitive === true,
    fill: f?.fill || 'normal',
    // 子字段只比结构三要素（key/label/sensitive）；hint 是文案，抖动太频繁不值得报
    fields: Array.isArray(fields)
      ? fields.map((s) => ({ key: String(s?.key || ''), label: String(s?.label || s?.key || ''), sensitive: s?.sensitive === true }))
      : null,
    // 表格列：类型与公式决定「这一格怎么算」，改了一定要报
    columns: Array.isArray(columns)
      ? columns.map((s) => ({
        key: String(s?.key || ''), label: String(s?.label || s?.key || ''),
        type: String(s?.type || 'text'), sensitive: s?.sensitive === true, formula: String(s?.formula || ''),
      }))
      : null,
    totals: Array.isArray(totals) ? totals : null,
  };
}

export function fieldDrift(sectionField: LooseField | null | undefined, templateField: LooseField | null | undefined): string[] {
  const a = normalizedFieldDef(sectionField);
  const b = normalizedFieldDef(templateField);
  return FIELD_CMP_KEYS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/**
 * 模板增量合并：把模板里**尚未出现在条目模板**的节点（字段与容器）补进去（只增，绝不改/删）。
 *
 * 规则：
 *   · 条目模板已有的 key 原样保留（含用户改过的 label/hint/fill/顺序），只回报定义漂移；
 *   · 缺的节点按模板的 parent/sort 挂进树：父容器缺就先补容器，成员关系自然成立；
 *   · 「原始资料」袋不在模板里（由 ensureSourceBuiltin 收口），合并时不碰。
 */
export function mergeTemplate(entryTemplate: StoreTemplate | null | undefined, preset: FieldTemplateDef | null | undefined) {
  const existingFields: FieldDef[] = (entryTemplate?.fields || []) as FieldDef[];
  if (!entryTemplate || !preset) return { fields: existingFields, addedGroups: [], addedFields: [], changedFields: [] };
  // 两侧都先归成结构树（入口形状可能是旧的 group + keys）。
  const existing = normalizeDefTree(existingFields as unknown as DefNode[]);
  const tpl = normalizeDefTree(templateFieldDefs(preset) as unknown as DefNode[]);
  const tplTree = defsToTree(tpl);

  const byKey = new Map(existing.map((f) => [String(f.key), { ...f }] as const));
  const addedFields: string[] = [];
  const addedGroups: string[] = [];
  const changedFields: Array<{ key: string; diff: string[] }> = [];
  const missing: DefNode[] = [];

  for (const node of tplTree) {
    const hit = byKey.get(node.key);
    if (hit) {
      if (node.kind !== 'container') {
        const diff = fieldDrift(hit, node.spec as LooseField);
        if (diff.length) changedFields.push({ key: node.key, diff });
      }
      continue;
    }
    const parent = node.parent && byKey.has(node.parent) ? node.parent : null;
    const def: DefNode = node.kind === 'container'
      ? { key: node.key, label: node.props.title || node.label, type: 'container', kind: 'container', parent, props: { ...node.props } }
      : { ...(node.spec || {}), key: node.key, label: node.label, type: node.type, parent };
    byKey.set(node.key, def);
    missing.push(def);
    addedFields.push(node.key);
    if (node.kind === 'container') addedGroups.push(node.key);
  }

  // 排序：保持已有兄弟顺序，缺的节点插到「模板里它前一个已存在的兄弟」之后
  // （没有前驱就插到后一个已存在兄弟之前；都没有就接尾）。
  const merged = [...existing.map((f) => byKey.get(String(f.key))!), ...missing];
  const groups = new Map<string | null, DefNode[]>();
  for (const d of merged) {
    const p = d.parent ?? null;
    const list = groups.get(p) || [];
    list.push(d);
    groups.set(p, list);
  }
  const tplChildren = new Map<string | null, string[]>();
  for (const r of tplTree) {
    const p = r.parent ?? null;
    tplChildren.set(p, [...(tplChildren.get(p) || []), r.key]);
  }
  for (const [p, list] of groups) {
    list.sort((a, b) => sortVal(a) - sortVal(b));
    const seq = tplChildren.get(p) || [];
    for (const key of seq) {
      const node = list.find((d) => String(d.key) === key);
      if (!node) continue;
      const at = list.indexOf(node);
      const prev = seq.slice(0, seq.indexOf(key)).reverse().find((k) => list.some((d) => String(d.key) === k));
      const next = seq.slice(seq.indexOf(key) + 1).find((k) => list.some((d) => String(d.key) === k));
      const target = prev ? list.findIndex((d) => String(d.key) === prev) + 1
        : next ? list.findIndex((d) => String(d.key) === next) : at;
      list.splice(at, 1);
      list.splice(Math.max(0, target > at ? target - 1 : target), 0, node);
    }
    list.forEach((d, i) => { d.sort = i; });
  }

  // 对外仍投影成旧形状（模板编辑器过渡期读 group/keys）；存储里的真相是树。
  return { fields: projectedFields(merged as never), addedGroups, addedFields, changedFields };
}

const sortVal = (d: DefNode): number => (Number.isFinite(Number(d.sort)) ? Number(d.sort) : 0);

export function fieldByKey(template: Pick<StoreTemplate, 'fields'> | null | undefined, key: unknown): FieldDef | null {
  return (template?.fields || []).find((x) => x.key === key) || null;
}

export function fieldByLabel(template: Pick<StoreTemplate, 'fields'> | null | undefined, label: unknown): FieldDef | null {
  const s = String(label || '').trim();
  return (template?.fields || []).find((x) => x.label === s || x.key === s) || null;
}

/**
 * 兼容转出：树 → 旧的「组字段 + keys」投影（**只读**，面板/模板编辑器过渡期还在读）。
 *
 * 这只是 API 边界的投影：存储里没有 keys，改了投影不会回写结构。
 * 等编辑器改完（后续任务）就删。
 */
export function projectedFields(fields: readonly FieldDef[] | null | undefined): FieldDef[] {
  const tree = defsToTree((fields || []) as unknown as DefNode[]);
  const kidsOf = (p: string | null) => tree.filter((x) => x.parent === p).map((x) => x.key);
  return tree.map((r) => {
    if (r.kind === 'container') {
      return {
        key: r.key, label: r.props.title || r.label || r.key, type: 'group',
        keys: kidsOf(r.key), collapsed: r.props.collapsed === true,
      } as unknown as FieldDef;
    }
    return {
      ...(r.spec || {}), key: r.key, label: r.label || r.key, type: r.type,
      group: r.parent ?? undefined,
    } as unknown as FieldDef;
  });
}
