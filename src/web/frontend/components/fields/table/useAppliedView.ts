// 视图应用 + 「自动排序」行序冻结（#214，从 index.tsx 拆出以守住 600 行门禁）。
// autoSort 开着：每次改值立刻按排序条件重排；关掉：冻结当前行序，直到排序条件 / 视图变化才重排。
import { useMemo, useRef } from 'react';
import { applyView } from '../../../../../shared/fields/table/index.ts';

export function useAppliedView(table: any, view: any) {
  const base = useMemo(() => applyView(table, view), [table, view]);
  const sortSig = `${view.id}|${view.autoSort ? '1' : '0'}|${JSON.stringify(view.sorts.map((s: any) => [s.field, s.dir]))}|${JSON.stringify(view.filter)}|${view.group}|${view.groupDir}|${JSON.stringify(view.hiddenFields)}`;
  const frozenRef = useRef<{ sig: string; order: number[] } | null>(null);
  return useMemo(() => {
    if (view.autoSort || !view.sorts.length || base.groups) {
      frozenRef.current = null;
      return base;
    }
    const ids = base.rows.map((r: any) => r.index);
    if (!frozenRef.current || frozenRef.current.sig !== sortSig) {
      frozenRef.current = { sig: sortSig, order: ids };
      return base;
    }
    const rank = new Map(frozenRef.current.order.map((id, i) => [id, i]));
    const rows = [...base.rows].sort((a: any, b: any) => (rank.get(a.index) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.index) ?? Number.MAX_SAFE_INTEGER));
    frozenRef.current = { sig: sortSig, order: rows.map((r: any) => r.index) };
    return { ...base, rows };
  }, [base, view.autoSort, view.sorts.length, sortSig]);
}
