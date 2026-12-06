// 模板字典的**定义树**（v13）：一套「扁平定义 + kind/parent/sort」的纯函数。
//
// 与 structureTree.ts 的分工：那边是条目的行集算子（move/add/set/remove），这边只做
// 「模板定义 ↔ 树行」的换算与归一（历史 group+keys 在这一层折一次）。
// 本文件零依赖（浏览器会打包 src/shared/**）。
import {
  flattenTree, isContainerRow, renumber,
  type ContainerProps, type TreeRow,
} from './structureTree.ts';

/** 模板字典里的一项（宽松形状：历史数据可能还是 group + keys）。 */
export interface DefNode {
  key: string;
  label?: string;
  type?: string;
  kind?: string;
  parent?: string | null;
  sort?: number;
  hint?: string;
  props?: ContainerProps;
  keys?: unknown;
  [k: string]: unknown;
}

/**
 * 容器 key 的可用名字：定义与容器共用一个 key 空间（同一张表主键是 (模板, key)），
 * 旧数据里「组 key == 成员字段 key」（如 `education` 组里有 `education` 字段）必须改名。
 *
 * 规则：能直接用就用；撞了就加 `Group`（再撞加序号）。`source` → `sourceGroup`
 * 正好与内置资料袋的 key 对齐，迁移后不会多出一条空容器。
 */
export function freeGroupKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let cand = `${base}Group`;
  let n = 2;
  while (taken.has(cand)) { cand = `${base}Group${n}`; n += 1; }
  return cand;
}

/** 这一项是不是容器行（v13 判据；旧的 type='group' 只在归一化入口认一次）。 */
export function isContainerDef(def: unknown): boolean {
  const d = def as { kind?: unknown; type?: unknown } | null | undefined;
  return !!d && (d.kind === 'container' || d.type === 'container');
}

/** 扁平定义（parent / kind 写在每一项上）→ 树行。 */
export function defsToTree(defs: readonly DefNode[] | null | undefined): TreeRow[] {
  const list = Array.isArray(defs) ? defs : [];
  const rows: TreeRow[] = list.map((d, i) => {
    const container = isContainerDef(d);
    const label = String(d.label ?? d.key);
    return container
      ? {
        key: String(d.key), kind: 'container', type: 'container', label, hint: String(d.hint ?? ''),
        parent: d.parent ?? null, sort: Number.isFinite(Number(d.sort)) ? Number(d.sort) : i,
        props: { layout: 'stack', title: label, ...(d.props || {}) },
      }
      : {
        key: String(d.key), kind: 'field', type: String(d.type || 'text'), label, hint: String(d.hint ?? ''),
        parent: d.parent ?? null, sort: Number.isFinite(Number(d.sort)) ? Number(d.sort) : i,
        props: {}, spec: d as unknown as Record<string, unknown>,
      };
  });
  return renumber(rows);
}

/** 树 → 扁平定义（容器写成 kind='container' 的一项，不是字段类型）。 */
export function treeToNodes(rows: readonly TreeRow[] | null | undefined): DefNode[] {
  return flattenTree(rows).map(({ row }) => {
    if (isContainerRow(row)) {
      return {
        key: row.key,
        label: row.props.title || row.label || row.key,
        type: 'container',
        kind: 'container',
        parent: row.parent,
        sort: row.sort,
        ...(row.hint ? { hint: row.hint } : {}),
        props: { ...row.props },
      };
    }
    return {
      ...(row.spec || {}),
      key: row.key,
      label: row.label || row.key,
      type: row.type,
      parent: row.parent,
      sort: row.sort,
      ...(row.hint ? { hint: row.hint } : {}),
    };
  });
}

/**
 * 模板字典的归一入口（唯一）：把任何历史形状收成「扁平 + kind/parent/sort」。
 *
 *   · 新形状（有 kind='container'）：只修 parent 指向 / 断环 / key 去重 / sort 收紧；
 *   · 旧形状（type='group' + keys）：用 `buildTreeFromDefs` 折成树再摊平，
 *     容器的 keys 从此不再落盘（归属在孩子自己的 parent 上）。
 *
 * 幂等：对已经归一过的字典再跑一次，结果一字不变。
 */
export function normalizeDefTree(defs: readonly DefNode[] | null | undefined): DefNode[] {
  const list = (Array.isArray(defs) ? defs : []).filter((d) => d && typeof d.key === 'string');
  // 旧作者态：组是 `type='group'` 的行（keys 引用成员），或字段上带 `group` 属性。
  // 先折成「容器 + parent」，再走下面的新形状收口（递归一次即收敛）。
  if (list.some((d) => d.type === 'group' || (d as { group?: unknown }).group != null)) {
    const containers = new Map<string, string>();
    const keyed = new Map<string, string>(); // 成员 → 容器（旧组字段的 keys）
    const leaves: DefNode[] = [];
    for (const d of list) {
      if (d.type === 'group') {
        const gid = String(d.key);
        containers.set(gid, String(d.label ?? gid));
        for (const k of Array.isArray(d.keys) ? d.keys.map(String) : []) {
          if (k !== gid && !keyed.has(k)) keyed.set(k, gid);
        }
        continue;
      }
      const { group, ...rest } = d as DefNode & { group?: unknown };
      const parent = group != null && group !== '' ? String(group) : (keyed.get(String(d.key)) ?? null);
      if (parent) containers.set(parent, containers.get(parent) || parent);
      leaves.push({ ...rest, parent });
    }
    for (const l of leaves) {
      if (l.parent && !containers.has(String(l.parent))) containers.set(String(l.parent), String(l.parent));
    }
    const cdefs: DefNode[] = [...containers].map(([key, label], i) => ({
      key, label, type: 'container', kind: 'container', parent: null, sort: i,
      props: { layout: 'stack', title: label },
    }));
    leaves.forEach((l, i) => { l.sort = cdefs.length + i; });
    return normalizeDefTree([...cdefs, ...leaves]);
  }
  const seen = new Set<string>();
  const rows: TreeRow[] = [];
  for (const [i, d] of list.entries()) {
    const key = String(d.key).trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const container = isContainerDef(d);
    rows.push({
      key,
      kind: container ? 'container' : 'field',
      type: container ? 'container' : String(d.type || 'text'),
      label: String(d.label ?? key),
      hint: String(d.hint ?? ''),
      parent: d.parent ?? null,
      sort: Number.isFinite(Number(d.sort)) ? Number(d.sort) : i,
      props: container ? { layout: 'stack', title: String(d.label ?? key), ...(d.props || {}) } : {},
      spec: d as unknown as Record<string, unknown>,
    });
  }
  const byKey = new Map(rows.map((r) => [r.key, r]));
  for (const r of rows) {
    if (r.parent == null) continue;
    const p = byKey.get(r.parent);
    if (!p || p.kind !== 'container' || p.key === r.key) r.parent = null;
  }
  // 断环：沿父链走回自己 → 剪掉环上最后一条父边。
  for (const start of rows) {
    const path: string[] = [];
    let cur: TreeRow | undefined = start;
    while (cur && !path.includes(cur.key)) { path.push(cur.key); cur = cur.parent ? byKey.get(cur.parent) : undefined; }
    if (cur && path.includes(cur.key)) {
      const last = byKey.get(path[path.length - 1]);
      if (last) last.parent = null;
    }
  }
  return treeToNodes(renumber(rows));
}

