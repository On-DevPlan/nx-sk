// 命名空间选择器（任务 #96，参照 nx-kv NsPicker；#99 改口径）：「当前空间 ▾」按钮 → 弹出面板。
// 顶部筛选分组输入框、每行名称 + 条目数 + 当前项勾选、底部「＋ 新建空间 / 管理命名空间…」。
// 键盘可达：Escape 关闭、Enter 选中首个匹配、选项均为原生 button（role=menuitem）。
//
// #99：删掉了「全部空间」这个**伪空间**——默认空间本身就是全集视图（收纳全部条目），
// 再挂一个「全部空间」只是重复；聚焦默认空间 = 看全部条目。
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Namespace } from '../../../../shared/model.ts';

export interface NsPickerProps {
  namespaces: Namespace[];
  focusNs: string;
  onFocus: (id: string) => void;
  onNew: () => void;
  onManage: () => void;
  /** 搜索中的提示（搜索时按全库检索，不受空间聚焦限制） */
  searching?: boolean;
}

export default function NsPicker({ namespaces, focusNs, onFocus, onNew, onManage, searching }: NsPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const popRef = useRef<HTMLSpanElement | null>(null);

  const list = Array.isArray(namespaces) ? namespaces : [];
  const current = list.find((n) => n.id === focusNs);
  // 搜索时按全库检索（不受空间限制）——文案不再用「全部空间」这个已删的伪空间名。
  const label = searching ? '搜索中（全库）' : (current?.name || '默认');

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const items = useMemo(() => list.map((n) => ({
    key: n.id,
    label: n.name,
    count: (n as Namespace & { count?: number }).count,
    builtin: n.builtin,
  })), [list]);
  const shown = q.trim()
    ? items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()))
    : items;

  const select = (key: string) => { onFocus(key); setOpen(false); setQ(''); };
  return (
    <span className="ns-picker" ref={rootRef}>
      <button
        type="button"
        className={`ns-picker-btn${open ? ' is-open' : ''}`}
        data-testid="ns-picker-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`当前命名空间：${label}`}
        onClick={(e) => {
          if (!open) {
            const r = e.currentTarget.getBoundingClientRect();
            setAt({ top: r.bottom + 6, left: r.left });
          }
          setOpen((v) => !v);
        }}
      >
        <span className="ns-picker-label">{label}</span>
        <span className="ns-picker-arrow" aria-hidden>▾</span>
      </button>
      {open ? createPortal(
        <span className="ns-picker-pop" role="menu" ref={popRef}
          style={{ top: at.top, left: at.left }}>
          <label className="ns-picker-search">
            <input
              value={q}
              placeholder="筛选空间…"
              aria-label="筛选命名空间"
              autoFocus
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && shown.length) select(shown[0]!.key); }}
            />
          </label>
          <span className="ns-picker-list">
            {shown.length ? shown.map((it) => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className={'ns-picker-item' + (it.key === focusNs ? ' is-current' : '')}
                data-testid="ns-picker-item"
                data-ns-id={it.key}
                title={it.builtin ? '默认空间收纳全部条目（聚焦它 = 看全部）' : it.label}
                onClick={() => select(it.key)}
              >
                <span className="ns-picker-item-name">{it.label}</span>
                {it.count !== undefined ? <span className="ns-picker-count" data-testid="ns-picker-count">{it.count}</span> : null}
                {it.key === focusNs ? <span className="ns-picker-check" aria-hidden="true">OK</span> : null}
              </button>
            )) : <span className="ns-picker-empty">没有匹配的命名空间</span>}
          </span>
          <span className="ns-picker-foot">
            <button type="button" onClick={() => { setOpen(false); onNew(); }}>＋ 新建空间</button>
            <button type="button" onClick={() => { setOpen(false); onManage(); }}>管理命名空间…</button>
          </span>
        </span>,
        document.body
      ) : null}
    </span>
  );
}
