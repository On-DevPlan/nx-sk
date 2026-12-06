// v12 → v13 的数据回填：模板字典的 group 扁平声明折成结构树。
//
// 与 v12（条目）同一套规则：
//   1. type='group' 的行 → kind='container'，props={layout:'stack', title:label, collapsed}；
//   2. 叶子行与嵌套组 → parent = 引用它的组 key（没有则 NULL = 根）；
//   3. sort 按 DFS 顺序收紧（原来是「组在前、叶子在后」的字典序）；
//   4. 解散旧模型合成的容器（sourceGroup / root+「未分组」）。
// 回填后做一致性断言（字段一个不少、parent 存在、无环）；失败即抛错回滚。
import type { Conn, Row } from '../driver.ts';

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

interface Info {
  key: string;
  label: string;
  type: string;
  spec: unknown;
  oldSort: number;
  parent: string | null;
  sort: number;
}

function backfillTemplate(db: Conn, templateId: string): number {
  const rows = db.all(
    'SELECT key, label, type, spec, sort, kind FROM template_fields WHERE template_id = :t ORDER BY sort, key',
    { t: templateId },
  ) as Row[];
  // 幂等：已经有容器行 = 这个模板回填过（容器的 spec 已换成 props，keys 不在库里了）。
  if (rows.some((r) => String(r.kind) === 'container')) {
    return rows.filter((r) => String(r.type) !== 'group').length;
  }
  const infos: Info[] = rows.map((r) => ({
    key: String(r.key),
    label: String(r.label ?? ''),
    type: String(r.type ?? ''),
    spec: r.spec,
    oldSort: Number(r.sort) || 0,
    parent: null,
    sort: 0,
  }));
  if (!infos.length) return 0;
  const byKey = new Map(infos.map((i) => [i.key, i]));
  const containers = infos.filter((i) => i.type === 'group');
  const legacy = new Set(containers.filter((i) => isLegacyContainer(i.key, i.label)).map((i) => i.key));

  // 归属：组字段 spec.keys 的引用（存在、非自己、先到先得）。
  const parentOf = new Map<string, string>();
  for (const g of containers) {
    if (legacy.has(g.key)) continue;
    for (const k of keysOf(g.spec)) {
      if (k === g.key || parentOf.has(k) || !byKey.has(k)) continue;
      parentOf.set(k, g.key);
    }
  }
  // 断环
  for (const start of [...parentOf.keys()]) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur != null && !path.includes(cur)) { path.push(cur); cur = parentOf.get(cur); }
    if (cur != null) parentOf.delete(path[path.length - 1]);
  }
  for (const key of legacy) byKey.delete(key);
  const live = infos.filter((i) => !legacy.has(i.key));
  for (const info of live) {
    const p = parentOf.get(info.key) ?? null;
    info.parent = p && byKey.has(p) && !legacy.has(p) ? p : null;
  }

  // 顺序：DFS（根按原 sort，兄弟按原 sort），再收紧成 0..n-1。
  const buckets = new Map<string | null, Info[]>();
  for (const info of live) {
    const list = buckets.get(info.parent) || [];
    list.push(info);
    buckets.set(info.parent, list);
  }
  // 兄弟顺序：**父容器 keys 声明的顺序**优先（旧模型里那就是显示顺序），其余按原 sort。
  for (const [parent, list] of buckets) {
    const declared = parent ? keysOf(byKey.get(parent)?.spec) : [];
    const rank = (k: string) => {
      const i = declared.indexOf(k);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    list.sort((a, b) => (rank(a.key) - rank(b.key)) || (a.oldSort - b.oldSort) || a.key.localeCompare(b.key));
  }
  const ordered: Info[] = [];
  const walk = (parent: string | null) => {
    for (const info of buckets.get(parent) || []) {
      ordered.push(info);
      if (info.type === 'group') walk(info.key);
    }
  };
  walk(null);
  // 环里的行（理论上已被剪掉）兜底：留在末尾，别丢。
  for (const info of live) if (!ordered.includes(info)) ordered.push(info);
  ordered.forEach((info, i) => { info.sort = i; });

  for (const info of live) {
    if (info.type === 'group') {
      const old = (parseJson(info.spec, {}) as Record<string, unknown>) || {};
      const props = { layout: 'stack', title: info.label || info.key, collapsed: old.collapsed === true };
      db.run(
        'UPDATE template_fields SET kind = :kind, parent = :parent, sort = :sort, spec = :spec WHERE template_id = :t AND key = :key',
        { kind: 'container', parent: info.parent, sort: info.sort, spec: JSON.stringify(props), t: templateId, key: info.key },
      );
    } else {
      db.run(
        'UPDATE template_fields SET kind = :kind, parent = :parent, sort = :sort WHERE template_id = :t AND key = :key',
        { kind: 'field', parent: info.parent, sort: info.sort, t: templateId, key: info.key },
      );
    }
  }
  for (const key of legacy) {
    db.run('DELETE FROM template_fields WHERE template_id = :t AND key = :key', { t: templateId, key });
  }
  return infos.filter((i) => i.type !== 'group').length;
}

function assertTree(db: Conn, templateId: string, fieldsBefore: number): void {
  const rows = db.all('SELECT key, kind, parent FROM template_fields WHERE template_id = :t', { t: templateId }) as Row[];
  const fields = rows.filter((r) => String(r.kind) !== 'container');
  if (fields.length !== fieldsBefore) {
    throw new Error(`v13 回填丢字段：模板 ${templateId} 迁移前 ${fieldsBefore} 个字段，迁移后 ${fields.length} 个`);
  }
  const byKey = new Map(rows.map((r) => [String(r.key), r]));
  for (const r of rows) {
    const parent = r.parent == null ? null : String(r.parent);
    if (parent === null) continue;
    if (!byKey.has(parent)) throw new Error(`v13 回填出悬空 parent：${r.key} → ${parent}（模板 ${templateId}）`);
    if (parent === String(r.key)) throw new Error(`v13 回填出自己当父：${r.key}（模板 ${templateId}）`);
  }
  for (const r of rows) {
    const seen = new Set<string>([String(r.key)]);
    let cur = r.parent == null ? null : String(r.parent);
    while (cur) {
      if (seen.has(cur)) throw new Error(`v13 回填出环：${[...seen].join(' → ')} → ${cur}（模板 ${templateId}）`);
      seen.add(cur);
      cur = byKey.get(cur)?.parent == null ? null : String(byKey.get(cur)!.parent);
    }
  }
}

export function applyV13(db: Conn): void {
  const templates = db.all('SELECT id FROM templates ORDER BY rowid') as Row[];
  for (const t of templates) {
    const id = String(t.id);
    const fieldsBefore = backfillTemplate(db, id);
    assertTree(db, id, fieldsBefore);
  }
}
