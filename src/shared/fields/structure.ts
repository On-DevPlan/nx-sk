// 字段层级（「组」）的**唯一实现**：组是字段，不是条目模板的第二份结构。
//
// 0.42 起模型变了：
//   · 条目模板只有 `fields[]` 这一种结构，没有 `groups[]`；
//   · 每个字段也不带 `group`；「组」是 type='group' 的一条字段，用 `keys` 引用
//     同条目模板里的其他字段 key（可以是标量字段，也可以嵌套另一个组字段）；
//   · **组是可选的 UI 容器**：字段不必属于任何组，组只决定「这几个字段要不要被一个带标题的容器括起来」。
//     实现上为了让版式有挂载点，normalizeStructure() 会把无组字段收进一个**自动补的「未分组」容器**
//     （ensureRoot）——那是显示层的落点，不是「字段必须属于组」的语义要求。
//     日常使用里这个「未分组」容器往往是最主要的那一个。
//
// 本文件必须保持**零依赖**：后端（core/fields/*）与面板（components/blockBoard 等）共用，
// 一旦 import 了 fs / node 内置模块，浏览器就打包不出来。这里只有纯函数。

/** 组字段的最小形状（读路径历史上可能出现脏数据，一律按宽松形态收）。 */
export interface GroupLike {
  key: string;
  label?: string;
  type?: string;
  keys?: unknown;
  [k: string]: unknown;
}

/** 归一化出来的结构视图。 */
export interface StructureView {
  /** 组 key → 该组的直接成员 key（顺序即显示顺序，已保证成员存在且不重复）。 */
  groups: Map<string, string[]>;
  /** 字段 key → 所属组 key（只有非 root 的普通字段与嵌套组才有）。 */
  parentOf: Map<string, string>;
  /** 顶层组 key（顺序 = 字段字典里出现的顺序）。 */
  roots: string[];
  /** **不属于任何组**的普通字段 key（平铺区；顺序 = 字段字典顺序）。 */
  loose: string[];
}

/**
 * 平铺区（不属于任何组的字段）的**保留 id**。
 *
 * 它只是**版式与顺序的存储桶**，不是一个组：面板不画它的标题，也不把它算进
 * 「这个条目模板有几个组」。存在的理由只有一个——块坐标与顺序总得有个归档的地方。
 */
export const FLAT_SECTION_ID = '__flat__';

/**
 * 旧模型留下的桶名（v11 早期叫「未归组」）：读的时候并进平铺区。
 * 留着是为了别把老库里已存的版式/顺序整份作废。
 */
export const LEGACY_FLAT_SECTION_ID = '__ungrouped__';

/** 这条定义是不是组字段（判据只此一处）。 */
export function isGroupDef(def: unknown): def is GroupLike & { type: 'group'; keys: string[] } {
  const d = def as GroupLike | null | undefined;
  return !!d && typeof d === 'object' && d.type === 'group';
}

/**
 * 组 key 的可用名字：字段与组共用一个 key 空间（同一张表主键是 (条目模板, key)），
 * 旧数据里「组 id == 成员字段 key」（如 `education` 组里有 `education` 字段）必须改名。
 *
 * 规则：能直接用就用；撞了就加 `Group`（再撞加序号）。`source` → `sourceGroup`
 * 正好与内置资料袋的 key 对齐，迁移后不会多出一条空组。
 */
export function freeGroupKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let cand = `${base}Group`;
  let n = 2;
  while (taken.has(cand)) { cand = `${base}Group${n}`; n += 1; }
  return cand;
}

/** 组字段声明的成员 key（脏数据一律回空数组）。 */
export function groupKeysOf(def: unknown): string[] {
  const keys = (def as GroupLike | null | undefined)?.keys;
  return Array.isArray(keys) ? keys.map(String).filter(Boolean) : [];
}

/**
 * 从字段字典推导结构：**假定已规范化**（写入/读路径都过 normalizeStructure）。
 * 面板侧只用来渲染，不做修复；要修复用 normalizeStructure。
 */
export function structureOf(defs: ReadonlyArray<{ key: string; type?: string; keys?: unknown }> | null | undefined): StructureView {
  const groups = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  const roots: string[] = [];
  const list = Array.isArray(defs) ? defs : [];
  const leaves = new Set(list.filter((d) => !isGroupDef(d)).map((d) => String(d.key)));
  const groupKeys = new Set(list.filter(isGroupDef).map((d) => String(d.key)));

  for (const def of list) {
    if (!isGroupDef(def)) continue;
    const key = String(def.key);
    const members = groupKeysOf(def).filter((k) => k !== key && (leaves.has(k) || groupKeys.has(k)));
    groups.set(key, members);
    for (const m of members) if (!parentOf.has(m)) parentOf.set(m, key);
  }
  for (const key of groups.keys()) if (!parentOf.has(key)) roots.push(key);
  // 平铺区：不属于任何组的普通字段（组是可选的 UI 容器，字段不必属于任何组）。
  const loose = list
    .filter((d) => !isGroupDef(d) && !parentOf.has(String(d.key)))
    .map((d) => String(d.key));
  return { groups, parentOf, roots, loose };
}

/**
 * 旧模型留下的两个容器字段：合成的「未分组」根组（key=`root`、label=`未分组`）
 * 与原始资料的组容器（key=`sourceGroup`）。
 *
 * 它们都是「结构里多出来的一层」：现在组是可选的 UI 容器，字段默认平铺在正文里，
 * 袋子自己就是一块 UI——所以这两个容器一律解散，成员回到平铺区。
 */
export function isLegacyContainerDef(def: { key?: unknown; type?: unknown; label?: unknown } | null | undefined): boolean {
  if (!def || def.type !== 'group') return false;
  const key = String(def.key ?? '');
  if (key === 'sourceGroup') return true;
  return key === 'root' && String(def.label ?? '') === '未分组';
}

/**
 * 解散旧模型留下的容器字段（见 `isLegacyContainerDef`）。
 *
 * 旧版本会把「没有被任何组接管的字段」收进一个叫「未分组」的根组，还给原始资料袋
 * 套了一层同名的组容器。于是每个模板都多出一块容器，把「大多数字段本来就不属于组」
 * 变成了一种**结构**。现在组是可选的 UI 容器：这些字段回到**平铺区**（正文里直接铺开）。
 */
export function dissolveLegacyContainers<T extends { key: string; type?: string; keys?: unknown; label?: string }>(
  defs: T[] | null | undefined,
): T[] {
  const list = Array.isArray(defs) ? defs : [];
  const gone = new Set(list.filter(isLegacyContainerDef).map((d) => String(d.key)));
  if (!gone.size) return list;
  return list
    .filter((d) => !gone.has(String(d.key)))
    .map((d) => {
      if (!isGroupDef(d)) return d;
      const keys = groupKeysOf(d).filter((k) => !gone.has(k));
      return { ...d, keys } as unknown as T;
    });
}

/**
 * 修复字段字典的结构不变量，返回**新数组**（不改入参）：
 *
 *  1. key 去重（先出现的赢）；
 *  2. 组声明的成员必须存在、不能是自己；重复归属只留首个（按字段字典顺序从前往后）；
 *  3. 成环的引用剪掉（DFS 时把回边丢弃）；
 *  4. 没有任何组接管的普通字段 → **保持无组**（平铺区；组是可选的 UI 容器）；
 *  5. 组字段的 `keys` 按修复结果写回（保证存储里只有这一份结构）；
 *  6. 旧模型自动合成的「未分组」根组解散（成员回到平铺区）。
 */
export function normalizeStructure<T extends { key: string; type?: string; keys?: unknown; label?: string }>(
  defs: T[] | null | undefined,
): T[] {
  const src = Array.isArray(defs) ? defs : [];
  // ── 1. key 去重 ──
  const seen = new Set<string>();
  const out: T[] = [];
  for (const d of src) {
    if (!d || typeof d !== 'object') continue;
    const key = String(d.key ?? '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...d, key });
  }

  const groupDefs = out.filter(isGroupDef);
  const fieldKeys = new Set(out.map((d) => String(d.key)));

  // 组自己的成员里若引用不存在的字段 / 自己 → 剪掉（成环在下面 DFS 时再剪）。
  const rawMembers = new Map<string, string[]>();
  for (const g of groupDefs) {
    const me = String(g.key);
    const list = groupKeysOf(g).filter((k) => k !== me && fieldKeys.has(k));
    rawMembers.set(me, list);
  }

  // ── 2/3. 归属唯一 + 断环（按字段字典顺序先到先得） ──
  // 每个节点至多一个父节点，所以「成环」只可能出现在组链上：从任一节点沿父链上溯，
  // 走回自己就是环——把闭环处那条父边剪掉即可（剪掉的是「后声明的那一层」）。
  const parentOf = new Map<string, string>();
  for (const g of groupDefs) {
    for (const child of rawMembers.get(String(g.key)) || []) {
      if (parentOf.has(child)) continue; // 2. 重复归属只留首个
      parentOf.set(child, String(g.key));
    }
  }
  for (const start of [...parentOf.keys()]) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur != null && !path.includes(cur)) {
      path.push(cur);
      cur = parentOf.get(cur);
    }
    if (cur != null && path.includes(cur)) {
      // path 里 cur 之后的整段是一个环：剪掉「环上最后一个节点 → 它父亲」这条边。
      const cycle = path.slice(path.indexOf(cur));
      const last = cycle[cycle.length - 1];
      parentOf.delete(last);
    }
  }

  // ── 4. 孤儿保持无组 ──
  // 组是**可选的 UI 容器**：没有组接管的普通字段就平铺在正文里（平铺区），
  // 不再被塞进一个合成的「未分组」根组——那会把「大多数字段本来就不属于组」
  // 变成一种结构，让面板凭空多出一块容器。
  const members = new Map<string, string[]>(groupDefs.map((g) => [String(g.key), [] as string[]]));

  // ── 5. 写回 keys（members 由 parentOf 重建，顺序沿用字段字典顺序） ──
  for (const [child, parent] of parentOf) {
    if (!members.has(parent)) members.set(parent, []);
    if (!members.get(parent)!.includes(child)) members.get(parent)!.push(child);
  }
  const withKeys = out.map((d) => (isGroupDef(d) ? ({ ...d, keys: members.get(String(d.key)) || [] } as unknown as T) : d));
  // ── 6. 旧模型合成的「未分组」根组解散（成员回到平铺区） ──
  return dissolveLegacyContainers(withKeys);
}

/**
 * 面板/正文板要用的分组清单：顶层组 + 每组的**直接成员定义**（含嵌套组，按 keys 顺序）。
 * 空成员组会被保留（用户刚建的空组要看得见，否则没法往里加字段）。
 */
export function boardGroupsOf<T extends { key: string; type?: string; keys?: unknown; label?: string }>(
  defs: ReadonlyArray<T> | null | undefined,
): Array<{ id: string; title: string; fields: T[] }> {
  const list = Array.isArray(defs) ? defs : [];
  const view = structureOf(list);
  const byKey = new Map(list.map((d) => [String(d.key), d]));
  return view.roots.map((id) => {
    const members = (view.groups.get(id) || []).map((k) => byKey.get(k)!).filter(Boolean);
    return { id, title: String(byKey.get(id)?.label ?? id), fields: members };
  });
}

