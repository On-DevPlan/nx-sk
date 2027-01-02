// 命名空间（任务 #96，参照 nx-kv 的 namespace 理念）：条目的分类归属与快速查询。
//
// 纪律：
//   - 每条条目恰好属于一个命名空间（entries.namespace_id 外键 NOT NULL）；
//   - 内置默认空间（ns_default）不可重命名 / 不可删除；
//   - 删除非空空间时，先把它的条目迁回默认空间，绝不产生孤儿条目；
//   - 全部读写走 mutateStore（乐观并发 rev），CLI 与 HTTP 同源。
import { loadStore, mutateStore } from '../../core/store.ts';
import { badInput, conflict, notFound } from '../../core/errors.ts';
import { newId, nowIso } from '../../core/ids.ts';
import { DEFAULT_NAMESPACE_ID, type Namespace } from '../../shared/model.ts';

/** 命名空间名校验：非空、去首尾空白、最长 60 字。 */
function cleanName(raw: unknown): string {
  const name = String(raw ?? '').trim();
  if (!name) throw badInput('命名空间名不能为空');
  if (name.length > 60) throw badInput('命名空间名不能超过 60 个字符');
  return name;
}

/** 按 id 或名称解析命名空间（id 优先）。 */
export function resolveNamespace(list: Namespace[], ref: unknown): Namespace {
  const key = String(ref ?? '').trim();
  if (!key) throw badInput('需要指定命名空间（id 或名称）');
  const hit = list.find((n) => n.id === key)
    || list.find((n) => n.name === key);
  if (!hit) throw notFound(`找不到命名空间「${key}」`);
  return hit;
}

/** 列出所有命名空间（附带每个空间的条目数，供选择器与 CLI 展示）。 */
export async function listNamespaces() {
  const store = await loadStore();
  const list = store.namespaces || [];
  const counts = new Map<string, number>();
  for (const e of store.entries) {
    const id = String(e.namespaceId || DEFAULT_NAMESPACE_ID);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return {
    count: list.length,
    namespaces: list.map((n) => ({
      ...n,
      builtin: n.id === DEFAULT_NAMESPACE_ID || n.builtin === true,
      count: counts.get(n.id) || 0,
    })),
  };
}

/** 新建命名空间；可选 moveKeys = 建完即把若干条目移入新空间（对齐 nx-kv newNsAndMove）。 */
export async function addNamespace({ name, sort, 'move-entries': moveKeys }: {
  name?: unknown; sort?: unknown; 'move-entries'?: unknown;
} = {}) {
  const clean = cleanName(name);
  const store = await loadStore();
  const list = store.namespaces || [];
  if (list.some((n) => n.name === clean)) {
    throw conflict(`已有叫「${clean}」的命名空间`);
  }
  const id = newId('ns');
  const at = nowIso();
  const nextSort = Number.isFinite(sort) ? Number(sort) : list.length;
  const moves = Array.isArray(moveKeys) ? moveKeys.map(String).filter(Boolean) : [];
  const known = new Set(store.entries.map((e) => e.id));
  const validMoves = [...new Set(moves)].filter((k) => known.has(k));
  if (moves.length && !validMoves.length) throw notFound('要移入的条目不存在');

  await mutateStore((s) => {
    s.namespaces = [...(s.namespaces || []), {
      id, name: clean, builtin: false, sort: nextSort, createdAt: at, updatedAt: at,
    }];
    if (validMoves.length) {
      const moveSet = new Set(validMoves);
      for (const e of s.entries) if (moveSet.has(e.id)) e.namespaceId = id;
    }
  });
  return {
    status: 'ok', created: true, id, name: clean, sort: nextSort,
    moved: validMoves.length,
    namespace: { id, name: clean, builtin: false, sort: nextSort, count: validMoves.length },
  };
}

/** 重命名命名空间（内置默认空间禁止改名）。 */
export async function updateNamespace(ref: unknown, patch: { name?: unknown; sort?: unknown } = {}) {
  const clean = patch.name !== undefined ? cleanName(patch.name) : undefined;
  const store = await loadStore();
  const target = resolveNamespace(store.namespaces || [], ref);
  if (target.id === DEFAULT_NAMESPACE_ID) {
    throw badInput('内置「默认」命名空间不可重命名');
  }
  const list = store.namespaces || [];
  if (clean && clean !== target.name && list.some((n) => n.id !== target.id && n.name === clean)) {
    throw conflict(`已有叫「${clean}」的命名空间`);
  }
  const nextSort = patch.sort !== undefined && Number.isFinite(Number(patch.sort)) ? Number(patch.sort) : target.sort;
  await mutateStore((s) => {
    const n = (s.namespaces || []).find((x) => x.id === target.id);
    if (!n) return;
    if (clean !== undefined) n.name = clean;
    n.sort = nextSort;
    n.updatedAt = nowIso();
  });
  return { status: 'ok', id: target.id, name: clean ?? target.name, sort: nextSort, changed: [
    ...(clean !== undefined ? ['name'] : []),
    ...(nextSort !== target.sort ? ['sort'] : []),
  ] };
}

/**
 * 删除命名空间：它的条目全部迁回内置默认空间（无孤儿、无删除条目）。
 * 内置默认空间不可删除。
 */
export async function removeNamespace(ref: unknown) {
  const store = await loadStore();
  const list = store.namespaces || [];
  const target = resolveNamespace(list, ref);
  if (target.id === DEFAULT_NAMESPACE_ID) {
    throw badInput('内置「默认」命名空间不可删除');
  }
  const moved = store.entries.filter((e) => String(e.namespaceId || DEFAULT_NAMESPACE_ID) === target.id).length;
  await mutateStore((s) => {
    s.namespaces = (s.namespaces || []).filter((n) => n.id !== target.id);
    for (const e of s.entries) {
      if (String(e.namespaceId || DEFAULT_NAMESPACE_ID) === target.id) e.namespaceId = DEFAULT_NAMESPACE_ID;
    }
  });
  return { status: 'ok', removed: { id: target.id, name: target.name, movedToDefault: moved } };
}

/** CLI 人读渲染。 */
export function renderNamespaceList(d: Awaited<ReturnType<typeof listNamespaces>>) {
  const lines = [`${d.count} 个命名空间`];
  for (const n of d.namespaces) {
    lines.push(`  ${n.id.padEnd(16)} ${n.name.padEnd(16)} ${String(n.count).padStart(4)} 条${n.builtin ? '  (内置)' : ''}`);
  }
  return lines.join('\n');
}

export function renderNamespaceChange(d: Awaited<ReturnType<typeof addNamespace>> | Awaited<ReturnType<typeof updateNamespace>> | Awaited<ReturnType<typeof removeNamespace>>) {
  if ('created' in d) return `已新建命名空间「${d.name}」（${d.id}）${d.moved ? `，移入 ${d.moved} 条` : ''}`;
  if ('removed' in d) return `已删除命名空间「${d.removed.name}」，${d.removed.movedToDefault} 条条目已回到「默认」`;
  return `已更新命名空间「${d.name}」（${d.id}）：${d.changed.join('、') || '无变化'}`;
}
