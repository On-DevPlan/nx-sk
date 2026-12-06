// 条目模板结构的**变更算子**（v13）：模板字典是结构树——归属看孩子的 `parent`，
// 顺序看兄弟间的 `sort`，容器是 `kind='container'` 的一行（没有值）。
//
// 对外仍保留「组」的措辞（add-group / rename-group / membersOf …）：CLI 与面板的词汇没变，
// 变的只是底下不再有 `keys` 这第二份引用表。
import type { FieldDef } from '../../shared/fields/types.ts';
import {
  isContainerDef, normalizeDefTree, type DefNode,
} from '../../shared/defTree.ts';
import { newContainerKey } from '../../shared/structureTree.ts';
import { validateFieldDef, validateGroupDef } from './validate.ts';

/** 容器定义的唯一造法（模板侧）。 */
export const containerDefOf = (key: string, label: string): FieldDef => ({
  key,
  label,
  type: 'container',
  kind: 'container',
  props: { layout: 'stack', title: label },
} as unknown as FieldDef);

/** 兼容旧名：组 == 容器。keys 参数只为不弄断调用方，成员关系由孩子的 parent 表达。 */
export const groupDefOf = (key: string, label: string, _keys: string[] = []): FieldDef => containerDefOf(key, label);

const nodes = (fields: readonly FieldDef[] | null | undefined): DefNode[] => (fields || []) as unknown as DefNode[];
const asFields = (defs: DefNode[]): FieldDef[] => defs as unknown as FieldDef[];
const sortOf = (d: DefNode, i: number): number => (Number.isFinite(Number(d.sort)) ? Number(d.sort) : i);

/**
 * 从 `--fields` / `--groups` 输入整份重建字典（CLI 与面板的「整体替换」入口）。
 *
 * 输入仍认历史写法：`--groups [{id,title}]` + 字段上的 `group`，以及面板投影回来的
 * `type='group'` 行。落成字典时一律折成结构树（容器 + parent），之后不再存 keys。
 */
export function fieldsFromInput(rawFields: unknown[], rawGroups: unknown[] | null | undefined): FieldDef[] {
  // --groups 声明的是**顶层**容器（旧 CLI 写法：只声明 id/title，成员挂在字段的 group 上）。
  const declaredRoot = new Map<string, string>();
  for (const [i, g] of (Array.isArray(rawGroups) ? rawGroups : []).entries()) {
    const parsed = validateGroupDef(g, i);
    declaredRoot.set(parsed.key, parsed.label);
  }
  const items: DefNode[] = [];
  for (const raw of rawFields) {
    const type = String((raw as { type?: unknown })?.type ?? '');
    // 输入里直接给的容器行（面板整份替换 / 导出包都可能是这个形状）：parent 照抄，
    // 嵌套容器不再压回根。
    if (type === 'group' || type === 'container') {
      const key = String((raw as { key?: unknown }).key ?? '').trim();
      if (!key) throw new Error('容器行缺少 key');
      const label = String((raw as { label?: unknown; props?: { title?: unknown } }).props?.title
        ?? (raw as { label?: unknown }).label ?? key);
      const parent = (raw as { parent?: unknown }).parent;
      items.push({
        key, label, type: 'container', kind: 'container',
        parent: parent == null || parent === '' ? null : String(parent),
        props: { layout: 'stack', title: label, ...((raw as { props?: Record<string, unknown> }).props || {}) },
      });
      continue;
    }
    const parsed = validateFieldDef(raw) as FieldDef & { group?: string };
    const group = parsed.group !== undefined ? parsed.group : (raw as { parent?: unknown }).parent;
    const { group: _drop, ...def } = parsed as FieldDef & { group?: string };
    items.push({ ...(def as unknown as DefNode), parent: group == null || group === '' ? null : String(group) });
  }
  // 声明过的顶层容器若输入里没有对应行 → 补一条（标题用声明的）。
  const have = new Set(items.map((d) => String(d.key)));
  for (const [key, label] of declaredRoot) {
    if (!have.has(key)) {
      have.add(key);
      items.push({ key, label, type: 'container', kind: 'container', parent: null, props: { layout: 'stack', title: label } });
    }
  }
  // 字段引用了没声明的容器 → 补一条（标题用 key），别让归属指向不存在的行。
  for (const d of items) {
    const p = d.parent == null ? null : String(d.parent);
    if (p && !have.has(p)) {
      have.add(p);
      items.push({ key: p, label: p, type: 'container', kind: 'container', parent: null, props: { layout: 'stack', title: p } });
    }
  }
  // 数组顺序就是期望的先序：显式重编 sort，别让旧 sort 把顺序拉回去。
  items.forEach((d, i) => { d.sort = i; });
  return asFields(normalizeDefTree(items) as DefNode[]);
}

/** 所有容器（顶层 + 嵌套，按字典顺序）。 */
export function containersOf(fields: readonly FieldDef[] | null | undefined): FieldDef[] {
  return (fields || []).filter((f) => isContainerDef(f));
}

/** 容器行（不存在 = null）。 */
export function groupFieldOf(fields: readonly FieldDef[] | null | undefined, groupKey: string): FieldDef | null {
  return (fields || []).find((f) => isContainerDef(f) && String(f.key) === groupKey) || null;
}

/** 某容器的直接成员 key（按 sort）。 */
export function membersOf(fields: readonly FieldDef[] | null | undefined, groupKey: string): string[] {
  return (fields || [])
    .filter((f) => (f as DefNode).parent === groupKey)
    .sort((a, b) => sortOf(a as DefNode, 0) - sortOf(b as DefNode, 0))
    .map((f) => String(f.key));
}

/** 字段当前所属容器（没有 = undefined）。 */
export function parentGroupOf(fields: readonly FieldDef[] | null | undefined, fieldKey: string): string | undefined {
  const hit = (fields || []).find((f) => String(f.key) === String(fieldKey)) as DefNode | undefined;
  return hit?.parent ? String(hit.parent) : undefined;
}

/** 把字段挂到目标容器（接尾）；parent=null 表示回到正文。 */
export function moveMemberTo(fields: readonly FieldDef[], fieldKey: string, groupKey: string | null): FieldDef[] {
  const key = String(fieldKey);
  const parent = groupKey == null || groupKey === '' ? null : String(groupKey);
  const siblings = (fields || []).filter((f) => (f as DefNode).parent === parent && String(f.key) !== key);
  const max = siblings.reduce((m, f) => Math.max(m, sortOf(f as DefNode, 0)), -1);
  return asFields(nodes(fields).map((d) => (String(d.key) === key ? { ...d, parent, sort: max + 1 } : d)));
}

/**
 * 同一容器内相邻换位。返回 [新字典, 被交换的邻居 key]；没有邻居 = null。
 */
export function moveWithinGroup(
  fields: readonly FieldDef[], groupKey: string | null, fieldKey: string, dir: 'up' | 'down',
): { fields: FieldDef[]; neighbor: string } | null {
  const parent = groupKey == null || groupKey === '' ? null : String(groupKey);
  const sibs = (fields || [])
    .filter((f) => (f as DefNode).parent === parent)
    .sort((a, b) => sortOf(a as DefNode, 0) - sortOf(b as DefNode, 0));
  const i = sibs.findIndex((f) => String(f.key) === String(fieldKey));
  if (i < 0) return null;
  const j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= sibs.length) return null;
  const neighbor = String(sibs[j].key);
  const next = nodes(fields).map((d) => ({ ...d }));
  const a = next.find((d) => String(d.key) === String(fieldKey))!;
  const b = next.find((d) => String(d.key) === neighbor)!;
  const sa = sortOf(a, i);
  const sb = sortOf(b, j);
  a.sort = sb;
  b.sort = sa;
  // 同 sort 兜底：同父兄弟按数组重排一次，保证严格相邻交换。
  const siblings = next
    .filter((d) => d.parent === parent)
    .sort((x, y) => sortOf(x, 0) - sortOf(y, 0) || String(x.key).localeCompare(String(y.key)));
  siblings.forEach((d, k) => { d.sort = k; });
  return { fields: asFields(normalizeDefTree(next) as DefNode[]), neighbor };
}

/** 新增一个空容器：默认插在「原始资料」之前（袋子是收尾用的乱入区）。 */
export function addGroupField(
  fields: readonly FieldDef[], group: { key: string; label: string }, opts: { before?: string } = {},
): FieldDef[] {
  const key = group.key || newContainerKey(nodes(fields), 'sec');
  const def: DefNode = {
    key, label: group.label || key, type: 'container', kind: 'container', parent: null,
    props: { layout: 'stack', title: group.label || key },
  };
  const list = nodes(fields).map((d) => ({ ...d }));
  const at = opts.before ? list.findIndex((d) => String(d.key) === opts.before) : -1;
  list.splice(at >= 0 ? at : list.length, 0, def);
  return asFields(normalizeDefTree(list) as DefNode[]);
}

/**
 * 改容器：改 label；改 key 时把孩子的 parent 一起改（否则整棵子树变成孤儿）。
 * 旧名保留（CLI 的 rename-group 还在用）。
 */
export function renameGroupField(
  fields: readonly FieldDef[], groupKey: string, { newKey, label }: { newKey?: string; label?: string },
): FieldDef[] {
  const from = String(groupKey);
  const to = newKey ? String(newKey) : from;
  const list = nodes(fields).map((d) => {
    const hit = String(d.key) === from;
    if (hit) {
      const next = { ...d, key: to, label: label || d.label };
      if (next.props) next.props = { ...next.props, title: label || next.props.title };
      return next;
    }
    if (d.parent === from) return { ...d, parent: to };
    return d;
  });
  return asFields(normalizeDefTree(list) as DefNode[]);
}

/** 删容器（调用方先确认它没有成员）。 */
export function removeGroupField(fields: readonly FieldDef[], groupKey: string): FieldDef[] {
  const key = String(groupKey);
  return asFields(nodes(fields).filter((d) => !(String(d.key) === key && isContainerDef(d))) as DefNode[]);
}
