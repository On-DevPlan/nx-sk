// v11 → v12 的数据回填：把「三份事实」折成结构树的一份。
//
// 旧模型里「一个字段在哪」记了三遍：
//   · 归属 —— 父组字段 spec.keys 里的引用；
//   · 组内顺序 —— entries.ext.order.groups[gid]（以及摊平的 order.fields）；
//   · 哪个组在正文第几块 —— entries.ext.layout.panels。
// 回填按设计文档 §六：
//   1. type='group' 的行 → kind='container'，props={layout:'stack', title:label, collapsed}；
//   2. 叶子行 → parent = 引用它的组 key（没有则 NULL = 根），嵌套组同理；
//   3. sort = 按 ext.order（panels → 各组顺序）摊平；没有 ext 就按 position（字段字典顺序）；
//   4. 清空 entries.ext 的 layout / order（列保留）。
//
// 另外解散两个**旧模型合成的容器**（`sourceGroup` / `root`+「未分组」）：它们不是用户
// 建的分组，成员本来就该平铺在正文里。迁移里一并拆掉，读侧就不用再靠 isLegacyContainerDef
// 兜一层「看不见的父」。
//
// 回填完做一致性断言（字段一个不少、parent 指向存在的行、无环）——断言失败直接抛错，
// 让整个迁移回滚，而不是把坏树落进库里。
import type { Conn, Row } from '../driver.ts';

/** 旧模型的「未分组」根组与资料袋组容器：只留在这里用于解散（与 shared/fields/structure.ts 同名常量同义）。 */
const LEGACY_SOURCE_GROUP_KEY = 'sourceGroup';
const LEGACY_ROOT_KEY = 'root';
const LEGACY_ROOT_LABEL = '未分组';

function parseJson(text: unknown, fallback: unknown): unknown {
  if (typeof text !== 'string' || !text) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

function keysOf(spec: unknown): string[] {
  const s = parseJson(spec, null) as { keys?: unknown } | null;
  return s && Array.isArray(s.keys) ? s.keys.map(String) : [];
}

function isLegacyContainer(key: string, label: string): boolean {
  if (key === LEGACY_SOURCE_GROUP_KEY) return true;
  return key === LEGACY_ROOT_KEY && label === LEGACY_ROOT_LABEL;
}

interface RowInfo {
  id: string;
  key: string;
  label: string;
  type: string;
  spec: unknown;
  position: number;
  /** 回填后的归属（null = 根）。 */
  parent: string | null;
  sort: number;
}

interface ExtDoc {
  order?: { fields?: unknown; groups?: unknown };
  layout?: { panels?: unknown };
}

/** 兄弟排序键：先按 ext.order 里的显式顺序，其次按 position（历史字段字典顺序）。 */
function rankOf(info: RowInfo, ext: ExtDoc | null, parent: string | null): [number, number] {
  const order = ext?.order || {};
  const flat = Array.isArray(order.fields) ? order.fields.map(String) : [];
  const panels = (ext?.layout && Array.isArray(ext.layout.panels)) ? ext.layout.panels.map(String) : [];
  if (parent) {
    const g = order.groups && typeof order.groups === 'object' && !Array.isArray(order.groups)
      ? (order.groups as Record<string, unknown>)[parent]
      : null;
    const seq = Array.isArray(g) ? g.map(String) : [];
    const at = seq.indexOf(info.key);
    if (at >= 0) return [0, at];
  } else {
    const at = panels.indexOf(info.key);
    if (at >= 0) return [0, at];
  }
  const fi = flat.indexOf(info.key);
  if (fi >= 0) return [1, fi];
  return [2, info.position];
}

/**
 * 回填一条条目的结构。返回 { fieldsBefore, containers, dissolved } 供断言与诊断。
 * 只 UPDATE / DELETE entry_fields，不重建表（DDL 已在 v12.sql 里加好三列）。
 */
function backfillEntry(db: Conn, entryId: string, ext: ExtDoc | null): { fieldsBefore: number; containers: number; dissolved: number } {
  const rows = db.all(
    'SELECT id, key, label, type, spec, position, kind FROM entry_fields WHERE entry_id = :id ORDER BY position, key',
    { id: entryId },
  ) as Row[];
  // 幂等：已经有容器行的条目说明回过填了（容器行的 spec 已换成 props，keys 不再在库里）。
  // 再跑一遍不能拿「空的 keys」重新推父链，否则整棵树会被压回根上。
  if (rows.some((r) => String(r.kind) === 'container')) {
    return { fieldsBefore: rows.filter((r) => String(r.type) !== 'group').length, containers: 0, dissolved: 0 };
  }
  const infos: RowInfo[] = rows.map((r) => ({
    id: String(r.id),
    key: String(r.key),
    label: String(r.label ?? ''),
    type: String(r.type ?? ''),
    spec: r.spec,
    position: Number(r.position) || 0,
    parent: null,
    sort: 0,
  }));
  if (!infos.length) return { fieldsBefore: 0, containers: 0, dissolved: 0 };

  const byKey = new Map(infos.map((i) => [i.key, i]));
  const containers = infos.filter((i) => i.type === 'group');
  const legacy = new Set(containers.filter((i) => isLegacyContainer(i.key, i.label)).map((i) => i.key));

  // ── 归属：组字段 spec.keys 的引用（与 normalizeStructure 同口径：存在、非自己、先到先得）──
  const parentOf = new Map<string, string>();
  for (const g of containers) {
    if (legacy.has(g.key)) continue;
    for (const k of keysOf(g.spec)) {
      if (k === g.key || parentOf.has(k) || !byKey.has(k)) continue;
      parentOf.set(k, g.key);
    }
  }
  // 断环：沿父链走回自己 → 剪掉环上最后一条父边。
  for (const start of [...parentOf.keys()]) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur != null && !path.includes(cur)) { path.push(cur); cur = parentOf.get(cur); }
    if (cur != null) parentOf.delete(path[path.length - 1]);
  }

  // ── 解散旧模型合成的容器：成员回到它们的上一层（通常是根）──
  let dissolved = 0;
  for (const key of legacy) {
    const row = byKey.get(key);
    if (!row) continue;
    dissolved += 1;
    byKey.delete(key);
  }

  const live = infos.filter((i) => !legacy.has(i.key));
  for (const info of live) {
    const p = parentOf.get(info.key) ?? null;
    info.parent = p && byKey.has(p) && !legacy.has(p) ? p : null;
  }

  // ── 顺序：每个父节点下的兄弟按 ext.order / position 排好，再收紧成 0..n-1 ──
  const buckets = new Map<string | null, RowInfo[]>();
  for (const info of live) {
    const list = buckets.get(info.parent) || [];
    list.push(info);
    buckets.set(info.parent, list);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => {
      const ra = rankOf(a, ext, a.parent);
      const rb = rankOf(b, ext, b.parent);
      return (ra[0] - rb[0]) || (ra[1] - rb[1]) || (a.position - b.position) || a.key.localeCompare(b.key);
    });
    list.forEach((info, i) => { info.sort = i; });
  }

  // ── 落库 ──
  for (const info of live) {
    if (info.type === 'group') {
      const old = (parseJson(info.spec, {}) as Record<string, unknown>) || {};
      // 容器的 props：layout/title/collapsed。旧 spec.keys 不再保留——归属改由孩子的 parent 表达。
      const props: Record<string, unknown> = { layout: 'stack', title: info.label || info.key, collapsed: old.collapsed === true };
      db.run(
        'UPDATE entry_fields SET kind = :kind, parent = :parent, sort = :sort, spec = :spec WHERE id = :id',
        { kind: 'container', parent: info.parent, sort: info.sort, spec: JSON.stringify(props), id: info.id },
      );
    } else {
      db.run(
        'UPDATE entry_fields SET kind = :kind, parent = :parent, sort = :sort WHERE id = :id',
        { kind: 'field', parent: info.parent, sort: info.sort, id: info.id },
      );
    }
  }
  for (const key of legacy) {
    db.run('DELETE FROM entry_fields WHERE entry_id = :id AND key = :key', { id: entryId, key });
  }

  return { fieldsBefore: infos.filter((i) => i.type !== 'group').length, containers: containers.length - dissolved, dissolved };
}

/**
 * 一致性断言：字段一个不少、parent 指向存在的行、无环、kind 合法。
 * @throws 任一不满足即抛错（迁移事务回滚，库停在 v11）
 */
function assertTree(db: Conn, entryId: string, fieldsBefore: number): void {
  const rows = db.all('SELECT key, kind, parent FROM entry_fields WHERE entry_id = :id ORDER BY sort', { id: entryId }) as Row[];
  const fields = rows.filter((r) => String(r.kind) !== 'container');
  if (fields.length !== fieldsBefore) {
    throw new Error(`v12 回填丢字段：条目 ${entryId} 迁移前 ${fieldsBefore} 个字段，迁移后 ${fields.length} 个`);
  }
  const byKey = new Map(rows.map((r) => [String(r.key), r]));
  for (const r of rows) {
    const kind = String(r.kind);
    if (kind !== 'field' && kind !== 'container') throw new Error(`v12 回填出未知 kind：${kind}（条目 ${entryId}）`);
    const parent = r.parent == null ? null : String(r.parent);
    if (parent === null) continue;
    if (!byKey.has(parent)) throw new Error(`v12 回填出悬空 parent：${r.key} → ${parent}（条目 ${entryId}）`);
    if (parent === String(r.key)) throw new Error(`v12 回填出自己当父：${r.key}（条目 ${entryId}）`);
  }
  for (const r of rows) {
    const seen = new Set<string>([String(r.key)]);
    let cur = r.parent == null ? null : String(r.parent);
    while (cur) {
      if (seen.has(cur)) throw new Error(`v12 回填出环：${[...seen].join(' → ')} → ${cur}（条目 ${entryId}）`);
      seen.add(cur);
      cur = byKey.get(cur)?.parent == null ? null : String(byKey.get(cur)!.parent);
    }
  }
}

export function applyV12(db: Conn): void {
  const entries = db.all('SELECT id, ext FROM entries ORDER BY rowid') as Row[];
  for (const e of entries) {
    const entryId = String(e.id);
    const ext = parseJson(e.ext, null) as ExtDoc | null;
    const { fieldsBefore } = backfillEntry(db, entryId, ext);
    assertTree(db, entryId, fieldsBefore);
  }
  // 4. 清空 entries.ext 的 layout / order：结构树接手后它们不再是真相，留着只会漂。
  //    列保留（ext 以后放这一条的小偏好），值归一成 JSON null。
  db.run("UPDATE entries SET ext = 'null' WHERE ext IS NOT NULL AND ext <> '' AND ext <> 'null'");
}
