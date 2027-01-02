// 命名空间（任务 #96 起，#99 改语义）：条目的分类与快速查询。
//
// 纪律（#99 改口径）：
//   - 命名空间不是条目的**归属**，是**成员关系**——同一条条目可以同时属于多个空间；
//   - 默认空间（ns_default）是**隐式全集**：收纳全部条目，不可重命名 / 不可删除，
//     也不能把条目「移出」默认空间（默认空间没有可减的成员）；
//   - 删除自定义空间 ≠ 删除条目：只删它的成员行，条目仍在、仍在默认空间里可见；
//   - 全部读写走 mutateStore（乐观并发 rev），CLI 与 HTTP 同源。
//
// 与 v20 的差别（一条命令）：v20 是「每条条目恰好一个 namespace_id」，删空间要把条目
// 「迁回默认」；v21 起归属落在联接表 entry_namespaces 上，同一条条目可以同时挂多个
// 空间，删空间只是把它的成员行删掉——**条目绝不因为空间的增删而消失**。
import { loadStore, mutateStore } from '../../core/store.ts';
import { badInput, conflict, notFound } from '../../core/errors.ts';
import { newId, nowIso } from '../../core/ids.ts';
import { addNamespaceId, DEFAULT_NAMESPACE_ID, removeNamespaceId, type Namespace } from '../../shared/model.ts';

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

/**
 * 列出所有命名空间（附带每个空间的条目数，供选择器与 CLI 展示）。
 *
 * 计数口径（#99）：默认空间 = **全部条目**（隐式全集，不是「没人要的篮子」）；
 * 自定义空间 = 它的**成员数**（一条条目可同时算进多个空间）。
 */
export async function listNamespaces() {
  const store = await loadStore();
  const list = store.namespaces || [];
  const counts = new Map<string, number>();
  for (const e of store.entries) {
    for (const id of e.namespaceIds || []) {
      if (id === DEFAULT_NAMESPACE_ID) continue; // 默认空间不靠成员行计数
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return {
    count: list.length,
    namespaces: list.map((n) => ({
      ...n,
      builtin: n.id === DEFAULT_NAMESPACE_ID || n.builtin === true,
      count: n.id === DEFAULT_NAMESPACE_ID ? store.entries.length : (counts.get(n.id) || 0),
    })),
  };
}

/**
 * 新建命名空间；可选 `add-entries` = 建完即把若干条目**加入**为该空间的成员
 * （条目同时仍在默认空间——命名空间不再是唯一归属）。
 */
export async function addNamespace({ name, sort, 'add-entries': addKeys, 'move-entries': legacyMove }: {
  name?: unknown; sort?: unknown; 'add-entries'?: unknown; 'move-entries'?: unknown;
} = {}) {
  if (legacyMove !== undefined && legacyMove !== null && legacyMove !== '') {
    throw badInput(
      '参数 --move-entries 已改语义：命名空间不再是条目的唯一归属，没有「移入」这回事。'
      + '请用 --add-entries <条目id,条目id>——把条目**加入**为该空间的成员（条目仍在默认空间）。',
    );
  }
  const clean = cleanName(name);
  const store = await loadStore();
  const list = store.namespaces || [];
  if (list.some((n) => n.name === clean)) {
    throw conflict(`已有叫「${clean}」的命名空间`);
  }
  const id = newId('ns');
  const at = nowIso();
  const nextSort = Number.isFinite(sort) ? Number(sort) : list.length;
  const asked = Array.isArray(addKeys) ? addKeys.map(String).filter(Boolean) : [];
  const known = new Set(store.entries.map((e) => e.id));
  const validAdds = [...new Set(asked)].filter((k) => known.has(k));
  if (asked.length && !validAdds.length) throw notFound('要加入的条目不存在');

  await mutateStore((s) => {
    s.namespaces = [...(s.namespaces || []), {
      id, name: clean, builtin: false, sort: nextSort, createdAt: at, updatedAt: at,
    }];
    if (validAdds.length) {
      const addSet = new Set(validAdds);
      for (const e of s.entries) if (addSet.has(e.id)) e.namespaceIds = addNamespaceId(e.namespaceIds, id);
    }
  });
  return {
    status: 'ok', created: true, id, name: clean, sort: nextSort,
    added: validAdds.length,
    namespace: { id, name: clean, builtin: false, sort: nextSort, count: validAdds.length },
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
 * 删除命名空间：**只删它的成员行，不删条目**。
 *
 * 它的成员条目随之不再属于这个空间，但条目本身还在——它们仍在默认空间里可见
 * （默认空间是隐式全集）。内置默认空间不可删除。
 */
export async function removeNamespace(ref: unknown) {
  const store = await loadStore();
  const list = store.namespaces || [];
  const target = resolveNamespace(list, ref);
  if (target.id === DEFAULT_NAMESPACE_ID) {
    throw badInput('内置「默认」命名空间不可删除');
  }
  const members = store.entries.filter((e) => (e.namespaceIds || []).includes(target.id)).length;
  await mutateStore((s) => {
    s.namespaces = (s.namespaces || []).filter((n) => n.id !== target.id);
    for (const e of s.entries) e.namespaceIds = removeNamespaceId(e.namespaceIds, target.id);
  });
  return { status: 'ok', removed: { id: target.id, name: target.name, members } };
}

/** CLI 人读渲染。 */
export function renderNamespaceList(d: Awaited<ReturnType<typeof listNamespaces>>) {
  const lines = [`${d.count} 个命名空间`];
  for (const n of d.namespaces) {
    lines.push(`  ${n.id.padEnd(16)} ${n.name.padEnd(16)} ${String(n.count).padStart(4)} 条${n.builtin ? '  (内置 · 收纳全部条目)' : ''}`);
  }
  return lines.join('\n');
}

export function renderNamespaceChange(d: Awaited<ReturnType<typeof addNamespace>> | Awaited<ReturnType<typeof updateNamespace>> | Awaited<ReturnType<typeof removeNamespace>>) {
  if ('created' in d) return `已新建命名空间「${d.name}」（${d.id}）${d.added ? `，加入 ${d.added} 条为成员` : ''}`;
  if ('removed' in d) return `已删除命名空间「${d.removed.name}」，${d.removed.members} 条条目不再属于它（条目本身都还在，仍在「默认」空间可见）`;
  return `已更新命名空间「${d.name}」（${d.id}）：${d.changed.join('、') || '无变化'}`;
}
