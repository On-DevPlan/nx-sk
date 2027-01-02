// 命名空间侧栏状态机（任务 #96；#99 改口径）：聚焦空间、新建/重命名/删除弹窗、条目按空间筛选。
// 持久化两份：空间 CRUD 落库（/api/namespaces），当前聚焦落 localStorage（纯 UI 选择）。
//
// #99：命名空间不再是条目的**唯一归属**，而是**成员关系**——一条条目可同时属于多个空间；
// 默认空间是**隐式全集**（收纳全部条目，聚焦它 = 看全部）。所以：
//   - 空间计数：默认空间 = 全部条目数；自定义空间 = 它的成员数；
//   - 条目筛选：按「成员关系」命中（默认空间命中一切）；
//   - 删空间 ≠ 删条目：只删它的成员行，条目仍在默认空间里可见。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { DEFAULT_NAMESPACE_ID, type Namespace } from '../../../../shared/model.ts';
import type { NsFormState } from './nsForm.tsx';

const FOCUS_KEY = 'nx-sk-ns-focus';

export interface NsCounts {
  [id: string]: number;
}

function loadFocus(): string {
  try { return localStorage.getItem(FOCUS_KEY) || DEFAULT_NAMESPACE_ID; } catch { return DEFAULT_NAMESPACE_ID; }
}

export function useSidebarNs(boot: { namespaces?: Namespace[] } | null, tree: Array<{ id: string; namespaceIds?: string[] }>, reload: () => Promise<unknown>) {
  const { dialog, toast } = useStore();
  const [focusNs, setFocusNsState] = useState<string>(loadFocus);
  const [form, setForm] = useState<NsFormState | null>(null);
  const [manageOpen, setManageOpen] = useState(false);

  const setFocusNs = useCallback((id: string) => {
    setFocusNsState(id);
    try { localStorage.setItem(FOCUS_KEY, id); } catch { /* 隐私模式 */ }
  }, []);

  const namespaces = useMemo<Array<Namespace & { count?: number }>>(() => {
    const list = Array.isArray(boot?.namespaces) && boot!.namespaces!.length
      ? boot!.namespaces!
      : [{ id: DEFAULT_NAMESPACE_ID, name: '默认', builtin: true, sort: 0, createdAt: null, updatedAt: null }];
    // 计数按**成员关系**数：一条条目可同时算进多个空间。
    // 默认空间的成员列表恒含它（隐式全集），所以它的计数天然 = 全部条目数。
    const counts: NsCounts = {};
    for (const n of tree) {
      for (const id of n.namespaceIds || [DEFAULT_NAMESPACE_ID]) {
        counts[id] = (counts[id] || 0) + 1;
      }
    }
    return list.map((n) => ({ ...n, builtin: n.id === DEFAULT_NAMESPACE_ID || n.builtin === true, count: counts[n.id] || 0 }));
  }, [boot?.namespaces, tree]);

  useEffect(() => {
    // boot 还没到（namespaces 是合成的单默认兜底）时不要回退——刷新页面上 localStorage
    // 里存的聚焦空间会先于 boot 渲染，此时回退会把用户的聚焦静默改回默认空间。
    const list = boot?.namespaces;
    if (!Array.isArray(list) || !list.length) return;
    if (!list.some((n) => n.id === focusNs)) {
      setFocusNs(DEFAULT_NAMESPACE_ID);
    }
  }, [focusNs, boot, setFocusNs]);

  /**
   * 条目 id → 是否属于当前聚焦空间。
   * 搜索时按全库检索（不过滤）；聚焦默认空间 = 看全部（默认空间是隐式全集，命中一切）。
   */
  const inFocus = useCallback((id: string, searching: boolean) => {
    if (searching) return true;
    const ids = tree.find((n) => n.id === id)?.namespaceIds || [DEFAULT_NAMESPACE_ID];
    return ids.includes(focusNs);
  }, [focusNs, tree]);

  const onCreate = useCallback(() => setForm({ id: '', name: '' }), []);

  const onSaveForm = useCallback(async (id: string, name: string) => {
    try {
      if (id) {
        await api(`/api/namespaces/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } });
        toast(`已重命名命名空间「${name}」`);
      } else {
        const created = await api<{ id: string; name: string }>('/api/namespaces', { method: 'POST', body: { name } });
        setForm(null);
        // 先 reload 把新空间带进 boot.namespaces，再聚焦——顺序反了会让「未知聚焦回退默认」
        // 的 effect 抢跑（此刻 namespaces 里还没有新空间，聚焦会被重置回默认）。
        await reload();
        setFocusNs(created.id);
        toast(`已新建命名空间「${created.name}」`);
      }
      setForm(null);
      await reload();
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [reload, setFocusNs, toast]);

  const onRemove = useCallback(async (ns: Namespace & { count?: number }) => {
    const ok = await dialog({
      message: `删除命名空间「${ns.name}」？它的 ${ns.count ?? 0} 条成员条目将不再属于这个空间——条目本身不会删除，仍在「默认」空间可见。`,
      danger: true,
      confirmText: '删除',
    });
    if (!ok) return;
    try {
      await api(`/api/namespaces/${encodeURIComponent(ns.id)}`, { method: 'DELETE' });
      if (focusNs === ns.id) setFocusNs(DEFAULT_NAMESPACE_ID);
      toast(`已删除「${ns.name}」，它的条目仍在「默认」空间可见`);
      await reload();
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [dialog, focusNs, reload, setFocusNs, toast]);

  /**
   * 把一条条目**加入**某个空间（管理弹窗里的「加入成员」）。
   * 入口仍是从默认空间（全集）里挑一条——条目本来就在默认空间，加进来只是多一个身份。
   */
  const onAddMember = useCallback(async (nsId: string, entryId: string, nsName: string) => {
    try {
      await api(`/api/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: { 'add-namespace': [nsId] } });
      toast(`已把条目加入命名空间「${nsName}」`);
      await reload();
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [reload, toast]);

  /** 把一条条目**移出**某个空间（条目本身不删，仍在默认空间可见）。 */
  const onRemoveMember = useCallback(async (nsId: string, entryId: string, nsName: string) => {
    try {
      await api(`/api/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: { 'remove-namespace': [nsId] } });
      toast(`已把条目移出命名空间「${nsName}」（条目仍在「默认」空间）`);
      await reload();
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [reload, toast]);

  return {
    namespaces, focusNs, setFocusNs, inFocus, form, setForm, manageOpen, setManageOpen,
    onCreate, onSaveForm, onRemove, onAddMember, onRemoveMember,
  };
}
