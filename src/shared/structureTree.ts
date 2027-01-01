// 条目结构树：**值 + 一棵有序树**（设计 docs/block-tree.md v3，schema v12）。
//
// 为什么有它：旧模型把「一个字段在哪」记了三遍——父组的 spec.keys（归属）、
// entries.ext.order（顺序）、entries.ext.layout（坐标）。三份数据必然漂移，
// 于是读侧要反向推导 parentOf、断环、认孤儿，嵌套组的成员还会被只认顶层的函数静默丢掉。
//
// 新模型只有一句：**行 = { key, kind, parent, sort, props }**。
//   · 归属是孩子自己的 `parent`（父行的 key），不是父亲的引用列表；
//   · 顺序就是 `sort`（兄弟间密集整数），没有第二份；
//   · `kind='container'` 的行没有值，props 带 layout/title/collapsed/ratios；
//   · 根（parent=null）的子节点就是正文——没有「平铺区」这层概念。
//
import type { FieldDef } from './fields/types.ts';

// 本文件**只放纯函数**（后端与面板共用；不得 import node / react）：
// 树推导、移动（含 side 并排）、块增删改、归档/恢复、校验。
// 存储层（core/db/repo.ts）负责把行落成 entry_fields 的三列 + spec。

export const BLOCK_KINDS = ['field', 'container'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** 结构行/块上的一条评论（v16：原 hint 的位置）。 */
export interface FieldComment {
  id: string;
  text: string;
  at?: string;
}

/** 从 meta 里取评论数组（脏数据一律当空数组）。shared 与 core 共用这一份。 */
export function commentsOf(meta: Record<string, unknown> | null | undefined): FieldComment[] {
  const raw = (meta || {}).comments;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => (c && typeof c === 'object' ? c as Record<string, unknown> : null))
    .filter((c): c is Record<string, unknown> => !!c && typeof c.text === 'string')
    .map((c) => ({ id: String(c.id || ''), text: String(c.text), ...(c.at ? { at: String(c.at) } : {}) }));
}

export const CONTAINER_LAYOUTS = ['stack', 'row'] as const;
export type ContainerLayout = (typeof CONTAINER_LAYOUTS)[number];

/** 容器的显示属性（字段的 props 留在 spec 里，不在这里重复）。 */
export interface ContainerProps {
  /** 子块怎么排：纵向（可带标题/折叠）还是并列成列。缺省 stack。 */
  layout?: ContainerLayout;
  /** 小节标题（stack 才有意义）。 */
  title?: string;
  collapsed?: boolean;
  /** 并列各列的比例（row 才有意义；长度 = 子节点数，和为 1）。 */
  ratios?: number[];
  [k: string]: unknown;
}

/**
 * 树里的一行（存储层的投影）。
 * 字段行的 spec/label/type 仍是自己的属性；容器行把它们换成 props。
 * v16：label 就是「用户名称」；描述已退役成评论（meta.comments）。
 */
export interface TreeRow {
  key: string;
  kind: BlockKind;
  /** 字段类型；容器恒为 'group'（本步保留旧类型名做读兼容，第 3 步再删）。 */
  type: string;
  label: string;
  parent: string | null;
  sort: number;
  props: ContainerProps;
  /** 归档（block-remove 的字段）：行与值都在，读侧不显示；restore 即回。 */
  archived?: boolean;
  /** 新建行时可带的存储字段（存储层透传，纯函数不解读）。 */
  spec?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  fill?: string | null;
  templateFieldId?: string | null;
  id?: string;
}

/** 树操作的返回：新行集 + 是否真的改了（调用方据此跳过无意义的写）。 */
export interface TreeResult {
  rows: TreeRow[];
  changed: boolean;
  /** 本次操作涉及的行（新建/移动/归档的 key），给渲染与调用方回显用。 */
  touched: string[];
  /** 被自动建/自动拆的容器 key（并排时包 row、解散时拆壳）。 */
  created?: string;
  dissolved?: string[];
  error?: string;
}

const isLive = (r: TreeRow): boolean => r.archived !== true;
const bySort = (a: TreeRow, b: TreeRow): number => (a.sort - b.sort) || a.key.localeCompare(b.key);

/** 存储行的结构形状（EntryFieldView 结构兼容；这里只取树需要的键）。 */
export interface StoredRowLike {
  id?: string;
  key: string;
  kind?: string;
  type: string;
  label: string;
  parent?: string | null;
  sort?: number;
  spec?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  fill?: string | null;
  templateFieldId?: string | null;
  archived?: boolean;
}

/** 存储行 → 树行（容器行的 props 就是它的 spec；归档 = meta.detached，与移除字段同一标记）。 */
export function rowsToTree(rows: readonly StoredRowLike[] | null | undefined): TreeRow[] {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const kind: BlockKind = r.kind === 'container' || (r.kind === undefined && r.type === 'group') ? 'container' : 'field';
    const spec = (r.spec || {}) as Record<string, unknown>;
    return {
      id: r.id,
      key: r.key,
      kind,
      type: r.type,
      label: r.label ?? r.key,
      parent: r.parent ?? null,
      sort: Number(r.sort) || 0,
      props: kind === 'container' ? { ...spec } as ContainerProps : {},
      archived: r.archived === true || r.meta?.detached === 1 || r.meta?.detached === true,
      spec: r.spec,
      meta: r.meta,
      fill: r.fill,
      templateFieldId: r.templateFieldId,
    };
  });
}

/** 容器判定（唯一判据）。 */
export function isContainerRow(row: { kind?: string } | null | undefined): boolean {
  return row?.kind === 'container';
}

/** 读侧的活行（归档行不参与渲染/校验，但仍留在存储里等 restore）。 */
export function liveRows(rows: readonly TreeRow[] | null | undefined): TreeRow[] {
  return (Array.isArray(rows) ? rows : []).filter(isLive);
}

/** 某个父节点下的直接子行（活行，已按 sort 排好）。 */
export function childrenOf(rows: readonly TreeRow[] | null | undefined, parent: string | null): TreeRow[] {
  return liveRows(rows).filter((r) => r.parent === parent).sort(bySort);
}

/** 沿 parent 上溯的祖先链（不含自己），带环保护。 */
export function ancestorsOf(rows: readonly TreeRow[] | null | undefined, key: string): string[] {
  const byKey = new Map(liveRows(rows).map((r) => [r.key, r]));
  const out: string[] = [];
  const seen = new Set<string>([key]);
  let cur = byKey.get(key)?.parent ?? null;
  while (cur && !seen.has(cur)) {
    out.push(cur);
    seen.add(cur);
    cur = byKey.get(cur)?.parent ?? null;
  }
  return out;
}

/** 是不是后代（用于「不能把容器拖进自己的子树」）。 */
export function isDescendantOf(rows: readonly TreeRow[] | null | undefined, key: string, maybeAncestor: string): boolean {
  return ancestorsOf(rows, key).includes(maybeAncestor);
}

/** 深度优先摊平：正文的阅读顺序 = 这个数组的顺序。 */
export function flattenTree(rows: readonly TreeRow[] | null | undefined): Array<{ row: TreeRow; depth: number }> {
  const out: Array<{ row: TreeRow; depth: number }> = [];
  const walk = (parent: string | null, depth: number) => {
    for (const r of childrenOf(rows, parent)) {
      out.push({ row: r, depth });
      if (isContainerRow(r)) walk(r.key, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** 面板/CLI 读的结构视图：摊平 + 层级 + 容器 props（`entry get` 与 `template dump` 共用）。 */
export interface BlockView {
  key: string;
  kind: BlockKind;
  type: string;
  label: string;
  parent: string | null;
  sort: number;
  depth: number;
  props?: ContainerProps;
  /** v16：评论数组（原 hint 的位置）。 */
  comments?: Array<{ id: string; text: string; at?: string }>;
}

export function structureView(rows: readonly TreeRow[] | null | undefined): BlockView[] {
  return flattenTree(rows).map(({ row, depth }) => ({
    key: row.key,
    kind: row.kind,
    type: row.type,
    label: row.label,
    parent: row.parent,
    sort: row.sort,
    depth,
    ...(row.kind === 'container' ? { props: row.props } : {}),
    ...(commentsOf(row.meta).length ? { comments: commentsOf(row.meta) } : {}),
  }));
}

/** 正文顺序的 key 清单（导出/序列化用）。 */
export function orderedKeys(rows: readonly TreeRow[] | null | undefined): string[] {
  return flattenTree(rows).map((x) => x.row.key);
}

/**
 * 归一：兄弟间 sort 收紧成 0..n-1，数组按 DFS 顺序重排。
 * 归档行保留 parent/sort 原值（restore 时有落点），统一排在数组末尾。
 */
export function renumber(rows: readonly TreeRow[] | null | undefined): TreeRow[] {
  const list = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const live = list.filter(isLive);
  const archived = list.filter((r) => !isLive(r));
  const buckets = new Map<string | null, TreeRow[]>();
  for (const r of live) {
    const bucket = buckets.get(r.parent) || [];
    bucket.push(r);
    buckets.set(r.parent, bucket);
  }
  for (const bucket of buckets.values()) {
    bucket.sort(bySort);
    bucket.forEach((r, i) => { r.sort = i; });
  }
  const out: TreeRow[] = [];
  const walk = (parent: string | null) => {
    for (const r of buckets.get(parent) || []) {
      out.push(r);
      if (isContainerRow(r)) walk(r.key);
    }
  };
  walk(null);
  // 环里的行不会被 walk 走到：宁可留在数组末尾（能被审计发现），也不要静默丢掉。
  const reached = new Set(out.map((r) => r.key));
  for (const r of live) if (!reached.has(r.key)) out.push(r);
  return [...out, ...archived];
}

/** 用 labels 生成一个不撞的容器 key（`col1` / `col2`…）。 */
export function newContainerKey(rows: ReadonlyArray<{ key: string }> | null | undefined, base = 'col'): string {
  const taken = new Set((rows || []).map((r) => r.key));
  for (let i = 1; i < 10000; i += 1) {
    const k = `${base}${i}`;
    if (!taken.has(k)) return k;
  }
  return `${base}_${Date.now()}`;
}

/** 等分比例（并列容器的默认：每列一样宽）。 */
export function uniformRatios(n: number): number[] {
  const count = Math.max(1, Math.trunc(n) || 1);
  const each = Math.round((1 / count) * 10000) / 10000;
  const out = new Array(count).fill(each);
  out[count - 1] = Math.round((1 - each * (count - 1)) * 10000) / 10000;
  return out;
}

/** 比例归一：夹到 [0.12, 0.88]、长度对齐子节点数、和为 1。 */
export function normalizeRatios(raw: unknown, n: number): number[] {
  const count = Math.max(1, Math.trunc(n) || 1);
  const list = Array.isArray(raw) ? raw.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0) : [];
  if (list.length !== count) return uniformRatios(count);
  const clamped = list.map((x) => Math.min(0.88, Math.max(0.12, x)));
  const sum = clamped.reduce((a, b) => a + b, 0) || 1;
  const out = clamped.map((x) => Math.round((x / sum) * 10000) / 10000);
  const drift = Math.round((1 - out.reduce((a, b) => a + b, 0)) * 10000) / 10000;
  out[out.length - 1] = Math.round((out[out.length - 1] + drift) * 10000) / 10000;
  return out;
}

/** 一致性校验：重复 key / 悬空 parent / parent 不是容器 / 自己是自己的父 / 成环。 */
export function validateTree(rows: readonly TreeRow[] | null | undefined): string[] {
  const issues: string[] = [];
  const live = liveRows(rows);
  const byKey = new Map<string, TreeRow>();
  for (const r of live) {
    if (byKey.has(r.key)) issues.push(`重复的行 key：${r.key}`);
    else byKey.set(r.key, r);
  }
  for (const r of live) {
    if (r.parent === null) continue;
    if (r.parent === r.key) { issues.push(`行「${r.key}」的父是自己`); continue; }
    const p = byKey.get(r.parent);
    if (!p) issues.push(`行「${r.key}」的 parent 指向不存在的行「${r.parent}」`);
    else if (!isContainerRow(p)) issues.push(`行「${r.key}」的 parent「${r.parent}」不是容器`);
  }
  for (const r of live) {
    const seen = new Set<string>([r.key]);
    let cur = r.parent;
    while (cur) {
      if (seen.has(cur)) { issues.push(`成环：${[...seen].join(' → ')} → ${cur}`); break; }
      seen.add(cur);
      cur = byKey.get(cur)?.parent ?? null;
    }
  }
  return [...new Set(issues)];
}

/** 组字段声明里引用的成员 key（脏数据回空数组）。 */
function groupKeysOf(def: unknown): string[] {
  const k = (def as { keys?: unknown } | null | undefined)?.keys;
  return Array.isArray(k) ? k.map(String) : [];
}

/**
 * 从一份**扁平字段定义**（旧形状：组字段 spec.keys 引用成员）推导树。
 *
 * 用途只有两处：迁移回填（v12）与「新条目按模板字典实例化」。
 * 成员存在性、重复归属只留首个、断环的规则与 `normalizeDefTree` 同口径——
 * 这里不重写那套规则，只把结果摊成 parent/sort。
 */
export function buildTreeFromDefs(defs: readonly FieldDef[] | null | undefined): TreeRow[] {
  const list = (Array.isArray(defs) ? defs : []).filter((d) => d && typeof d.key === 'string');
  const byKey = new Map(list.map((d) => [String(d.key), d as unknown as Record<string, unknown>]));
  const groupKeys = new Set(list.filter((d) => String(d.type) === 'group').map((d) => String(d.key)));
  const parentOf = new Map<string, string>();
  // 每个组声明的成员（存在、不是自己、只认第一个归属）——与 normalizeDefTree 同口径。
  for (const d of list) {
    if (String(d.type) !== 'group') continue;
    const keys = Array.isArray((d as unknown as { keys?: unknown }).keys)
      ? ((d as unknown as { keys: unknown[] }).keys).map(String)
      : [];
    for (const k of keys) {
      if (k === String(d.key) || parentOf.has(k) || !byKey.has(k)) continue;
      parentOf.set(k, String(d.key));
    }
  }
  // 断环：沿父链走回自己就剪掉「环上最后一条父边」。
  for (const start of [...parentOf.keys()]) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur != null && !path.includes(cur)) { path.push(cur); cur = parentOf.get(cur); }
    if (cur != null) parentOf.delete(path[path.length - 1]);
  }
  const counters = new Map<string | null, number>();
  const rows: TreeRow[] = list.map((d) => {
    const key = String(d.key);
    const container = groupKeys.has(key);
    const parent = parentOf.get(key) ?? null;
    const sort = counters.get(parent) ?? 0;
    counters.set(parent, sort + 1);
    return {
      key,
      kind: container ? 'container' : 'field',
      type: container ? 'group' : String(d.type || 'text'),
      label: String((d as unknown as { label?: unknown }).label ?? key),
      parent,
      sort,
      props: container
        ? {
          layout: (d as unknown as { layout?: unknown }).layout === 'row' ? 'row' : 'stack',
          title: String((d as unknown as { label?: unknown }).label ?? key),
          collapsed: (d as unknown as { collapsed?: unknown }).collapsed === true,
        }
        : {},
      spec: structuredClone(d as unknown as Record<string, unknown>),
    };
  });
  // 兄弟顺序以**父组声明的 keys 顺序**为准（旧模型里那就是显示顺序），根按字段字典顺序。
  const byParent = new Map<string | null, TreeRow[]>();
  for (const r of rows) {
    const list2 = byParent.get(r.parent) || [];
    list2.push(r);
    byParent.set(r.parent, list2);
  }
  for (const [parent, siblings] of byParent) {
    const declared = parent ? groupKeysOf(byKey.get(parent)) : [];
    const rank = new Map<string, number>();
    declared.forEach((k, i) => { if (!rank.has(k)) rank.set(k, i); });
    siblings
      .sort((a, b) => {
        const ra = rank.has(a.key) ? rank.get(a.key)! : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b.key) ? rank.get(b.key)! : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      })
      .forEach((r, i) => { r.sort = i; });
  }
  return renumber(rows);
}

/**
 * 树 → 扁平字段定义（**读兼容**用：现有面板/序列化仍读 defs + keys）。
 *
 * 容器行输出成 `{key, label, type:'group', keys: 直接子行的 key}`；字段行输出自己的 spec。
 * 这只是投影，不是第二份真相——写路径永远只写树。
 */
export function treeToDefs(rows: readonly TreeRow[] | null | undefined): FieldDef[] {
  const live = liveRows(rows);
  const kids = new Map<string | null, string[]>();
  for (const r of live) {
    const list = kids.get(r.parent) || [];
    list.push(r.key);
    kids.set(r.parent, list);
  }
  return flattenTree(live).map(({ row }) => {
    if (!isContainerRow(row)) {
      return { ...(row.spec || {}), key: row.key, label: row.label || row.key, type: row.type } as unknown as FieldDef;
    }
    return {
      ...(row.spec || {}),
      key: row.key,
      label: row.props.title ?? row.label ?? row.key,
      type: 'group',
      keys: kids.get(row.key) || [],
      collapsed: row.props.collapsed === true,
    } as unknown as FieldDef;
  });
}

/** 某个容器行的 props（非容器 = 空对象）。 */
export function propsOf(row: TreeRow | null | undefined): ContainerProps {
  return row && isContainerRow(row) ? { ...(row.props || {}) } : {};
}

/** 在 rows 里摘掉一行（返回新数组）。 */
function without(rows: TreeRow[], key: string): TreeRow[] {
  return rows.filter((r) => r.key !== key);
}

/** 把 row 插到 parent 的第 at 个位置（at<0 = 接尾），并给同父兄弟重排 sort。 */
function placeUnder(rows: TreeRow[], row: TreeRow, parent: string | null, at: number): void {
  const siblings = rows.filter((r) => r.parent === parent && isLive(r) && r.key !== row.key).sort(bySort);
  const index = at < 0 || at > siblings.length ? siblings.length : at;
  siblings.splice(index, 0, row);
  row.parent = parent;
  siblings.forEach((r, i) => { r.sort = i; });
  // 调用方可能已经把 row 从数组里摘掉（move），这里保证它回到行集里。
  if (!rows.includes(row)) rows.push(row);
}

/** 正文顺序 + 归属 的指纹：两份树指纹相同 = 结构没变（不必写盘）。 */
function signature(rows: readonly TreeRow[]): string {
  return flattenTree(rows).map(({ row }) => `${row.key}>${row.parent ?? ''}`).join('|');
}

export interface MoveOptions {
  key: string;
  /** 目标容器 key；null / 'root' = 根（正文）。 */
  parent?: string | null;
  /** 插到这个兄弟之前；不给 = 接尾。side 并排时它是**锚点块**。 */
  before?: string | null;
  /** 并排：落到锚点块的左侧/右侧（必要时自动包一层 row）。 */
  side?: 'left' | 'right' | null;
}

/**
 * 移动一个块（换序 / 移入容器 / 回到根 / 并排）——所有拖拽归一成这一个操作。
 *
 * 并排的落法（设计 §三）：
 *   · 锚点块的父容器已经是 row → 成为它旁边的一列（比例按列数等分）；
 *   · 否则（父是 stack / 根）→ 就地包一层 row，两块各占一半。
 */
export function moveBlock(rows: readonly TreeRow[] | null | undefined, opts: MoveOptions): TreeResult {
  const next = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const moving = next.find((r) => r.key === opts.key);
  if (!moving) return { rows: next, changed: false, touched: [], error: `没有块「${opts.key}」` };
  if (moving.archived) return { rows: next, changed: false, touched: [], error: `块「${opts.key}」已归档，先 restore 再移动` };
  const parent = opts.parent === undefined || opts.parent === null || opts.parent === 'root' ? null : String(opts.parent);
  if (parent !== null) {
    const p = next.find((r) => r.key === parent);
    if (!p) return { rows: next, changed: false, touched: [], error: `没有容器「${parent}」` };
    if (!isContainerRow(p)) return { rows: next, changed: false, touched: [], error: `「${parent}」不是容器，不能作为落点` };
    if (parent === opts.key || isDescendantOf(next, parent, opts.key)) {
      return { rows: next, changed: false, touched: [], error: `不能把「${opts.key}」拖进它自己或它的子块「${parent}」` };
    }
  }
  const anchorKey = opts.before ? String(opts.before) : null;
  const side = opts.side === 'left' || opts.side === 'right' ? opts.side : null;

  const rest = without(next, moving.key);

  if (side && anchorKey) {
    const anchor = rest.find((r) => r.key === anchorKey);
    if (!anchor) return { rows: next, changed: false, touched: [], error: `没有锚点块「${anchorKey}」` };
    const anchorParentKey = anchor.parent;
    const anchorParent = anchorParentKey ? rest.find((r) => r.key === anchorParentKey) : null;
    if (anchorParent && isContainerRow(anchorParent) && anchorParent.props.layout === 'row') {
      // 已经是并列容器：加一列。
      const sibs = rest.filter((r) => r.parent === anchorParentKey && isLive(r)).sort(bySort);
      const at = sibs.findIndex((r) => r.key === anchorKey);
      placeUnder(rest, moving, anchorParentKey, side === 'left' ? at : at + 1);
      const count = rest.filter((r) => r.parent === anchorParentKey && isLive(r)).length;
      anchorParent.props = { ...anchorParent.props, ratios: normalizeRatios(null, count) };
      return { rows: renumber(rest), changed: true, touched: [moving.key], created: anchorParentKey ?? undefined };
    }
    // 否则就地包一层 row：新容器顶替锚点原来的位置，锚点与被移动的块成为两列。
    const containerKey = newContainerKey(rest);
    const anchorSort = anchor.sort;
    const container: TreeRow = {
      key: containerKey,
      kind: 'container',
      type: 'group',
      label: '',
      parent: anchorParentKey,
      sort: anchorSort,
      props: { layout: 'row', ratios: [0.5, 0.5] },
    };
    anchor.parent = containerKey;
    anchor.sort = side === 'left' ? 1 : 0;
    moving.parent = containerKey;
    moving.sort = side === 'left' ? 0 : 1;
    // 容器插到锚点原来的槽位（同父兄弟里第一个排在锚点之后的之前）。
    const sibs = rest.filter((r) => r.parent === anchorParentKey && isLive(r) && r.key !== anchor.key).sort(bySort);
    const at = sibs.findIndex((r) => r.sort > anchorSort);
    sibs.splice(at < 0 ? sibs.length : at, 0, container);
    sibs.forEach((r, i) => { r.sort = i; });
    rest.push(container, moving);
    return { rows: renumber(rest), changed: true, touched: [moving.key], created: containerKey };
  }

  // 普通移动：同父换序 / 异父移入。
  const targetParent = parent;
  const siblings = rest.filter((r) => r.parent === targetParent && isLive(r)).sort(bySort);
  const at = anchorKey ? siblings.findIndex((r) => r.key === anchorKey) : -1;
  const sigBefore = signature(next);
  placeUnder(rest, moving, targetParent, at);
  const out = renumber(rest);
  // 结构真的变了才落盘：同父 + 同一个落点 = 幂等（CLI 报 skipped，不做无意义的写）。
  const changed = signature(out) !== sigBefore;
  return { rows: out, changed, touched: changed ? [moving.key] : [] };
}

export interface AddBlockOptions {
  key: string;
  kind?: BlockKind;
  type?: string;
  label?: string;
  parent?: string | null;
  before?: string | null;
  layout?: ContainerLayout;
  title?: string;
  collapsed?: boolean;
  props?: ContainerProps;
}

/** 加一行（字段或容器）。key 撞了直接报错——存储层用 key 定位，不能有二义。 */
export function addBlock(rows: readonly TreeRow[] | null | undefined, opts: AddBlockOptions): TreeResult {
  const next = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const key = String(opts.key || '').trim();
  if (!key) return { rows: next, changed: false, touched: [], error: '缺少块的 key' };
  if (next.some((r) => r.key === key)) return { rows: next, changed: false, touched: [], error: `块「${key}」已存在` };
  const parent = opts.parent === undefined || opts.parent === null || opts.parent === 'root' ? null : String(opts.parent);
  if (parent !== null) {
    const p = next.find((r) => r.key === parent);
    if (!p) return { rows: next, changed: false, touched: [], error: `没有容器「${parent}」` };
    if (!isContainerRow(p)) return { rows: next, changed: false, touched: [], error: `「${parent}」不是容器，不能作为落点` };
  }
  const kind: BlockKind = opts.kind === 'container' ? 'container' : 'field';
  const label = String(opts.label ?? opts.title ?? key);
  const row: TreeRow = {
    key,
    kind,
    type: kind === 'container' ? 'group' : String(opts.type || 'text'),
    label,
    parent,
    sort: 0,
    props: kind === 'container'
      ? {
        layout: opts.layout === 'row' ? 'row' : 'stack',
        title: String(opts.title ?? label),
        collapsed: opts.collapsed === true,
        ...(opts.props || {}),
      }
      : {},
  };
  placeUnder(next, row, parent, opts.before ? next.filter((r) => r.parent === parent && isLive(r)).sort(bySort)
    .findIndex((r) => r.key === String(opts.before)) : -1);
  const after = renumber(next);
  // 并列容器的 ratios 跟着子节点数对齐。
  for (const r of after) {
    if (isContainerRow(r) && r.props.layout === 'row') {
      const count = after.filter((x) => x.parent === r.key && isLive(x)).length;
      r.props = { ...r.props, ratios: normalizeRatios(r.props.ratios, Math.max(1, count)) };
    }
  }
  return { rows: after, changed: true, touched: [key] };
}

export interface SetBlockOptions {
  key: string;
  title?: string;
  label?: string;
  collapsed?: boolean;
  layout?: ContainerLayout;
  ratios?: number[];
}

/** 改一行的显示属性：容器改 props（title/collapsed/layout/ratios），字段改 label（名称）。 */
export function setBlock(rows: readonly TreeRow[] | null | undefined, opts: SetBlockOptions): TreeResult {
  const next = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const row = next.find((r) => r.key === opts.key);
  if (!row) return { rows: next, changed: false, touched: [], error: `没有块「${opts.key}」` };
  const before = JSON.stringify({ props: row.props, label: row.label });
  if (isContainerRow(row)) {
    const props: ContainerProps = { ...row.props };
    if (opts.title !== undefined) props.title = String(opts.title);
    if (opts.collapsed !== undefined) props.collapsed = opts.collapsed === true;
    if (opts.layout !== undefined) props.layout = opts.layout === 'row' ? 'row' : 'stack';
    // 并列容器的 ratios 永远对齐到子节点数（缺省按列数等分）——不给 UI 留「长度不对」的中间态。
    const count = next.filter((r) => r.parent === row.key && isLive(r)).length;
    if ((props.layout || 'stack') === 'row') {
      props.ratios = normalizeRatios(opts.ratios !== undefined ? opts.ratios : props.ratios, Math.max(1, count));
    } else if (opts.ratios !== undefined) {
      props.ratios = normalizeRatios(opts.ratios, Math.max(1, count));
    }
    row.props = props;
    if (props.title !== undefined) row.label = String(props.title);
  } else {
    if (opts.label !== undefined) row.label = String(opts.label);
  }
  const changed = JSON.stringify({ props: row.props, label: row.label }) !== before;
  return { rows: renumber(next), changed, touched: changed ? [row.key] : [] };
}

/**
 * 删一行：容器 → 子块**提升一层**（顶替它原来的位置）；字段 → 归档（行与值都留着）。
 * 归档而不是硬删的理由：字段的值住在 field_data，硬删就再也找不回来了。
 */
export function removeBlock(rows: readonly TreeRow[] | null | undefined, key: string): TreeResult {
  const next = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const row = next.find((r) => r.key === key);
  if (!row) return { rows: next, changed: false, touched: [], error: `没有块「${key}」` };
  if (!isContainerRow(row)) {
    if (row.archived) return { rows: next, changed: false, touched: [] };
    // 归档前记下相邻的两个兄弟：归位不能只靠 sort 数字——之后再删别的块、renumber 一压，
    // 那个数字就指向别人了（实测「删 B 删 C，先撤 B 再撤 C」会变成 A C B D）。
    // **算上已归档的兄弟**：同一容器里连删两块时，后删那个在「活兄弟」里已经看不到先删的，
    // 两个锚点都会是 null，乱序撤回就退回 sort 数字、顺序反成 C B（评审实测 PBC → PCB）。
    const sibs = next.filter((r) => r.parent === row.parent && r.key !== row.key).sort(bySort);
    const mine = Number(row.sort) || 0;
    const before = sibs.filter((r) => (Number(r.sort) || 0) <= mine);
    const after = sibs.filter((r) => (Number(r.sort) || 0) > mine);
    row.meta = {
      ...(row.meta || {}),
      detachedPrev: before.length ? before[before.length - 1].key : null,
      detachedNext: after.length ? after[0].key : null,
    };
    row.archived = true;
    return { rows: renumber(next), changed: true, touched: [key] };
  }
  const parent = row.parent;
  const at = next.filter((r) => r.parent === parent && isLive(r)).sort(bySort).findIndex((r) => r.key === key);
  const kids = next.filter((r) => r.parent === key && isLive(r)).sort(bySort);
  // 先摘掉容器，再按顺序把孩子插回它原来的位置。
  let insertAt = at < 0 ? -1 : at;
  for (const kid of kids) {
    kid.parent = parent;
    const sibs = next.filter((r) => r.parent === parent && isLive(r) && r.key !== kid.key && r.key !== key).sort(bySort);
    const index = insertAt < 0 ? sibs.length : Math.min(insertAt, sibs.length);
    sibs.splice(index, 0, kid);
    sibs.forEach((r, i) => { r.sort = i; });
    if (insertAt >= 0) insertAt += 1;
  }
  const after = renumber(next.filter((r) => r.key !== key));
  return { rows: after, changed: true, touched: kids.map((k) => k.key), dissolved: [key] };
}

/**
 * 恢复一个归档的块（落点沿用归档时的 parent/sort；父没了就回根）。
 *
 * 归位细节：归档时 live 行会被 `renumber` 重新压成连续整数，原 sort 那一格已经被后一个
 * 兄弟占住（删中间那块 → 它原来的 sort=1 被下一个兄弟拿去）。直接把 sort 恢复成 1 会并列，
 * 再按 key 兜底就跑到别处（实测「撤回后跑到末尾」）。所以先退半格插回原来那一格之前，
 * 交给 renumber 收敛成整数——删除时后面的兄弟整体前移，退半格正好回到原位。
 */
export function restoreBlock(rows: readonly TreeRow[] | null | undefined, key: string): TreeResult {
  const next = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const row = next.find((r) => r.key === key);
  if (!row) return { rows: next, changed: false, touched: [], error: `没有块「${key}」` };
  if (!row.archived) return { rows: next, changed: false, touched: [] };
  row.archived = false;
  if (row.parent) {
    const p = next.find((r) => r.key === row.parent && !r.archived);
    if (!p || !isContainerRow(p)) row.parent = null;
  }
  // 优先按归档时记下的左右兄弟归位：
  //   右边锚点（沿归档链找到的第一个活块）→ 插到它前面；
  //   否则左边锚点同理 → 接在它后面；两边都没有 → 退回 sort-0.5。
  // 锚点本身可能也归档了（同一容器连删两块）：沿着它的 detachedPrev/Next 继续找，
  // 一跳就够覆盖「先撤 B 再撤 C」这类乱序；加步数上限防脏数据成环。
  const meta = { ...(row.meta || {}) };
  const prevKey = typeof meta.detachedPrev === 'string' ? meta.detachedPrev : '';
  const nextKey = typeof meta.detachedNext === 'string' ? meta.detachedNext : '';
  delete meta.detachedPrev;
  delete meta.detachedNext;
  row.meta = meta;
  const anchorOf = (k: string, dir: 'prev' | 'next'): TreeRow | undefined => {
    let cur = k;
    const seen = new Set<string>();
    for (let i = 0; i < 32 && cur; i += 1) {
      if (seen.has(cur)) return undefined;
      seen.add(cur);
      const hit = next.find((r) => r.key === cur && r.parent === row.parent);
      if (!hit) return undefined;
      if (!hit.archived) return hit;
      const m = hit.meta || {};
      const step = dir === 'next' ? m.detachedNext : m.detachedPrev;
      cur = typeof step === 'string' ? step : '';
    }
    return undefined;
  };
  const prev = anchorOf(prevKey, 'prev');
  const nxt = anchorOf(nextKey, 'next');
  if (nxt) row.sort = (Number(nxt.sort) || 0) - 0.5;
  else if (prev) row.sort = (Number(prev.sort) || 0) + 0.5;
  else row.sort = (Number(row.sort) || 0) - 0.5;
  return { rows: renumber(next), changed: true, touched: [key] };
}

/**
 * 自动解散（树里不残留空壳，设计 §三）：
 *   · row 只剩一列 / 一列都没有 → 拆掉 row，子块提升一层；
 *   · 作为列的 stack 只剩一块且没有标题 → 拆掉 stack，那块直接当列。
 *
 * `onlyKeys` 给定时只拆这些容器——自动解散是**给隐式空壳收尾**的（并排时包出来的 row、
 * 被搬空的那一列），不该把用户显式建好的空容器/单列容器当成垃圾清掉。
 */
export function dissolveContainers(
  rows: readonly TreeRow[] | null | undefined,
  onlyKeys?: readonly string[],
): { rows: TreeRow[]; dissolved: string[] } {
  let cur = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const allowed = onlyKeys !== undefined ? new Set(onlyKeys) : null;
  const dissolved: string[] = [];
  let guard = 0;
  for (;;) {
    if (guard++ > 200) break;
    const live = cur.filter(isLive);
    // 深度优先挑「最里层」的空壳：一列里套着一列时，先拆里层再拆外层，
    // 否则外层先拆会把里层顶到根上、看起来像「拆错了容器」。
    const depthOf = (r: TreeRow): number => ancestorsOf(live, r.key).length;
    const victim = live
      .filter((r) => {
        if (!isContainerRow(r)) return false;
        if (allowed && !allowed.has(r.key)) return false;
        const kids = live.filter((x) => x.parent === r.key);
        if (kids.length === 0) return r.props.layout === 'row';
        if (r.props.layout === 'row' && kids.length === 1) return true;
        const parentRow = r.parent ? live.find((x) => x.key === r.parent) : null;
        const asColumn = !!parentRow && isContainerRow(parentRow) && parentRow.props.layout === 'row';
        return asColumn && kids.length === 1 && !r.props.title;
      })
      .sort((a, b) => depthOf(b) - depthOf(a))[0];
    if (!victim) break;
    const res = removeBlock(cur, victim.key);
    if (!res.changed) break;
    cur = res.rows;
    dissolved.push(victim.key);
  }
  return { rows: dissolved.length ? cur : (Array.isArray(rows) ? [...rows] : []), dissolved };
}
