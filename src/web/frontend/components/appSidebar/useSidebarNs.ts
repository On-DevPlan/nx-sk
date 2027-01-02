// 命名空间侧栏状态机（任务 #96）：聚焦空间、新建/重命名/删除弹窗、条目按空间筛选。
// 持久化两份：空间 CRUD 落库（/api/namespaces），当前聚焦落 localStorage（纯 UI 选择）。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client.ts';
import { useStore } from '../../store.tsx';
import { DEFAULT_NAMESPACE_ID, type Namespace } from '../../../../shared/model.ts';
import { ALL_NS_KEY } from './nsPicker.tsx';
import type { NsFormState } from './nsForm.tsx';

const FOCUS_KEY = 'nx-sk-ns-focus';

export interface NsCounts {
  [id: string]: number;
}

function loadFocus(): string {
  try { return localStorage.getItem(FOCUS_KEY) || DEFAULT_NAMESPACE_ID; } catch { return DEFAULT_NAMESPACE_ID; }
}

export function useSidebarNs(boot: { namespaces?: Namespace[] } | null, tree: Array<{ id: string; namespaceId?: string }>, reload: () => Promise<unknown>) {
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
    const counts: NsCounts = {};
    for (const n of tree) {
      const id = String(n.namespaceId || DEFAULT_NAMESPACE_ID);
      counts[id] = (counts[id] || 0) + 1;
    }
    return list.map((n) => ({ ...n, builtin: n.id === DEFAULT_NAMESPACE_ID || n.builtin === true, count: counts[n.id] || 0 }));
  }, [boot?.namespaces, tree]);

  useEffect(() => {
    // boot 还没到（namespaces 是合成的单默认兜底）时不要回退——刷新页面上 localStorage
    // 里存的聚焦空间会先于 boot 渲染，此时回退会把用户的聚焦静默改回默认空间。
    const list = boot?.namespaces;
    if (!Array.isArray(list) || !list.length) return;
    if (focusNs !== ALL_NS_KEY && !list.some((n) => n.id === focusNs)) {
      setFocusNs(DEFAULT_NAMESPACE_ID);
    }
  }, [focusNs, boot, setFocusNs]);

  /** 条目 id → 是否属于当前聚焦空间（全部空间 / 搜索时不过滤）。 */
  const inFocus = useCallback((id: string, searching: boolean) => {
    if (searching || focusNs === ALL_NS_KEY) return true;
    return String(tree.find((n) => n.id === id)?.namespaceId || DEFAULT_NAMESPACE_ID) === focusNs;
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
      message: `删除命名空间「${ns.name}」？空间里的 ${ns.count ?? 0} 条条目会回到「默认」，条目本身不会删除。`,
      danger: true,
      confirmText: '删除',
    });
    if (!ok) return;
    try {
      await api(`/api/namespaces/${encodeURIComponent(ns.id)}`, { method: 'DELETE' });
      if (focusNs === ns.id) setFocusNs(DEFAULT_NAMESPACE_ID);
      toast(`已删除「${ns.name}」，条目已回到「默认」`);
      await reload();
    } catch (e) {
      toast((e as Error)?.message || String(e), 'bad');
    }
  }, [dialog, focusNs, reload, setFocusNs, toast]);

  return {
    namespaces, focusNs, setFocusNs, inFocus, form, setForm, manageOpen, setManageOpen,
    onCreate, onSaveForm, onRemove,
  };
}
