// 条目级扩展元数据：**这一条**自己的版式与字段排序。
//
// 为什么要有它：版式（谁在前、谁在后、多宽多高）是**显示关系**，不是字段字典的一部分。
// 同一个条目模板下的每一条，内容不同、想摆的样子也不同——「张三的简历」与「李四的简历」
// 该有不同的块序。把版式存在条目模板上，就等于让所有人共用一份编排（改一条动全部）。
// 所以每条条目自带一份 `ext`（entries.ext 列，schema v11），存自己的版式与顺序；
// 条目模板的版式退回到「默认编排」的角色（新建条目时的起点，不是共享状态）。
//
// `entries.ext` 列（schema v11）：它是**条目自身属性**，不是字段——
// 与 v10 的 description 同一条纪律（不参与完整度、不属于分组、不在字段下拉里）。
// 本文件只留纯函数：文档归一 / 顺序推导 / 组内排序。
//
// 本文件必须**零依赖**（浏览器会打包 src/shared/**）：只有纯函数与类型。
import { sanitizeLayout, type BlockLayout, type GroupLayout } from './blockLayout.ts';
import { FLAT_SECTION_ID, LEGACY_FLAT_SECTION_ID } from './fields/structure.ts';

/** ext 文档的版本。结构变了才加，读的时候按版本兜底。 */
export const EXT_DOC_VERSION = 1;

/** 字段排序：全部字段的顺序 + 每个分组内部的顺序。 */
export interface EntryExtOrder {
  /** 面板顺序 → 组内顺序，摊平成一条（读的人不必再拼）。 */
  fields?: string[];
  /** 分组 id → 该组内的字段顺序。 */
  groups?: Record<string, string[]>;
}

/** ext 文档（ext 字段的值）。 */
export interface EntryExtDoc {
  v: number;
  /** 本条目的块版式（null = 用条目模板的默认编排）。 */
  layout?: BlockLayout | null;
  /** 本条目的字段排序。 */
  order?: EntryExtOrder | null;
  updatedAt?: string;
}

/**
 * 排序归一：字段顺序 = 字符串数组（去重、保序）；分组顺序 = gid → 字符串数组。
 *
 * 旧模型的「未归组」桶（`__ungrouped__`）读进来时并进**平铺区**（`__flat__`）——
 * 组是可选的 UI 容器，平铺区才是正常布局，不该在数据里留一个「未归组」的概念。
 */
export function sanitizeExtOrder(raw: unknown): EntryExtOrder | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as { fields?: unknown; groups?: unknown };
  const out: EntryExtOrder = {};
  if (Array.isArray(r.fields)) {
    const list: string[] = [];
    for (const x of r.fields) {
      const s = String(x ?? '').trim();
      if (s && !list.includes(s)) list.push(s);
    }
    if (list.length) out.fields = list;
  }
  if (r.groups && typeof r.groups === 'object' && !Array.isArray(r.groups)) {
    const groups: Record<string, string[]> = {};
    for (const [gid, list] of Object.entries(r.groups as Record<string, unknown>)) {
      const id = gid === LEGACY_FLAT_SECTION_ID ? FLAT_SECTION_ID : String(gid || '').trim();
      if (!id || !Array.isArray(list)) continue;
      const keys: string[] = [];
      for (const x of list) {
        const s = String(x ?? '').trim();
        if (s && !keys.includes(s)) keys.push(s);
      }
      if (keys.length) groups[id] = [...(groups[id] || []), ...keys.filter((k) => !groups[id]?.includes(k))];
    }
    if (Object.keys(groups).length) out.groups = groups;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * ext 文档归一：坏形状一律当「没有」；版式过 `sanitizeLayout`（手搓的脏 JSON 不许进来）。
 * 字符串也认——命令行里 `--set ext='{"v":1,…}'` 传进来的是一串 JSON。
 */
export function sanitizeExtDoc(raw: unknown): EntryExtDoc | null {
  let r = raw;
  if (typeof r === 'string') {
    const s = r.trim();
    if (!s) return null;
    try { r = JSON.parse(s); } catch { return null; }
  }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const o = r as { layout?: unknown; order?: unknown; updatedAt?: unknown };
  const layout = sanitizeLayout(o.layout);
  const order = sanitizeExtOrder(o.order);
  if (!layout && !order) return null;
  return {
    v: EXT_DOC_VERSION,
    layout: layout ?? null,
    order: order ?? null,
    ...(o.updatedAt ? { updatedAt: String(o.updatedAt) } : {}),
  };
}

/**
 * 把一组字段按 ext.order.groups[gid] 排好（不认识/没记录的字段保持原相对序，接在末尾）。
 *
 * 为什么要这个纯函数：**排序的消费方不止一处**——块布局按版式坐标排、
 * 表单视图（单列流式）没有坐标可用，只能按这份顺序表排；两处口径必须同一份。
 */
export function orderFieldsByGroup<T extends { key: string }>(
  fields: ReadonlyArray<T> | null | undefined,
  seq: ReadonlyArray<string> | null | undefined,
): T[] {
  const list = Array.isArray(fields) ? [...fields] : [];
  const order = Array.isArray(seq) ? seq.map(String) : [];
  if (!order.length) return list;
  const rank = new Map<string, number>();
  order.forEach((k, i) => { if (!rank.has(k)) rank.set(k, i); });
  const big = Number.MAX_SAFE_INTEGER;
  return list
    .map((f, i) => ({ f, i, r: rank.has(String(f.key)) ? rank.get(String(f.key))! : big }))
    .sort((a, b) => (a.r - b.r) || (a.i - b.i))
    .map((x) => x.f);
}

/** 取某个分组的块顺序（按 y 再 x 排——面板就是这个顺序）。断点优先 'lg'，没有就用第一档。 */
function orderedItemsOf(group: GroupLayout | undefined): string[] {
  if (!group) return [];
  const bps = Object.keys(group.layouts || {});
  const bp = bps.includes('lg') ? 'lg' : bps[0];
  if (!bp) return [];
  return [...(group.layouts[bp] || [])]
    .sort((a, b) => (a.y - b.y) || (a.x - b.x))
    .map((it) => it.i);
}

/**
 * 从一份版式推出**字段顺序**：面板顺序（`panels`）→ 每组内的块序。
 *
 * 为什么顺序要单独存一份：版式说的是「块在哪」，顺序说的是「谁在前」。
 * 两者在网格模式下同源，但顺序是**跨断点稳定**的那一份（窄屏折行时块会换行，
 * 顺序不变）——把它显式落盘，读的人（面板、CLI、导出包）就不必再从坐标反推。
 */
export function extOrderFromLayout(
  layout: unknown,
  groups: Array<{ id: string; fields: Array<{ key: string }> }>,
): EntryExtOrder {
  const l = sanitizeLayout(layout);
  const order: EntryExtOrder = { fields: [], groups: {} };
  if (!l) return order;
  const ids = [...l.panels, ...groups.map((g) => g.id).filter((id) => !l.panels.includes(id))];
  const flat: string[] = [];
  for (const gid of ids) {
    const g = groups.find((x) => x.id === gid);
    if (!g) continue;
    const keys = g.fields.map((f) => String(f.key));
    const seq = orderedItemsOf(l.groups[gid]).filter((k) => keys.includes(k));
    // 版式里没有的字段接在组尾（与 reconcileLayout 的「新字段接组尾」同一条口径）。
    for (const k of keys) if (!seq.includes(k)) seq.push(k);
    if (!seq.length) continue;
    order.groups![gid] = seq;
    for (const k of seq) flat.push(k);
  }
  order.fields = flat;
  return order;
}
