// dbdesign 检查器的共用小件（任务 #144）：图标操作钮、列表 filter、可撤回的删除。
//
// 口径与 quick 历史区一致：
//   · 每项操作是 SVG 图标（asset/icon 一处登记），aria-label/title 给无障碍名与悬浮说明；
//   · 列表带关键词过滤，过滤只影响列表本体，末行「＋ 添加」永远在最下；
//   · 可撤销操作不弹确认框，删除给一条带「撤回」的 toast + 回收箱条目；
//   · 撤回时按 doc 快照整体还原（removeTable 会连带摘外键/评论，只放回表会丢数据）。
import { useMemo, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { Icon } from '../../../../asset/icon/index.tsx';
import type { IconName } from '../../../../asset/icon/index.tsx';

/** 图标操作钮：内部只有一颗 Icon，无障碍名由 aria-label 给，悬浮出主题色浅阴影。 */
export function IconAct({ name, label, hint, onClick, kind = '', disabled = false }: {
  name: IconName;
  label: string;
  /** 悬浮说明（缺省用 label）。无障碍名仍由 aria-label=label 给。 */
  hint?: string;
  onClick: () => void;
  kind?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`dbd-icon-act${kind ? ` ${kind}` : ''}`}
      aria-label={label}
      title={hint || label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={name} size="sm" />
    </button>
  );
}

/** 列表关键词过滤：返回过滤后的条目与原数组下标（拖拽换序要映射回完整数组）。 */
export function useFilter<T>(items: T[], textOf: (item: T) => string): {
  query: string;
  setQuery: (q: string) => void;
  filtered: T[];
  indices: number[];
  filter: ReactNode;
} {
  const [query, setQuery] = useState('');
  const { filtered, indices } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: T[] = [];
    const idx: number[] = [];
    items.forEach((item, i) => {
      if (q && !textOf(item).toLowerCase().includes(q)) return;
      list.push(item);
      idx.push(i);
    });
    return { filtered: list, indices: idx };
  }, [items, query, textOf]);
  return {
    query,
    setQuery,
    filtered,
    indices,
    filter: (
      <label className="dbd-filter">
        <Icon name="search" size="sm" />
        <input
          className="dbd-filter-input"
          value={query}
          placeholder="过滤"
          aria-label="过滤列表"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
    ),
  };
}

/** 列表行拖拽换序（原生 HTML5 DnD，与 quick 历史区同一套，无新依赖）。 */
export function useDragReorder(onReorder: (from: number, to: number) => void): {
  dragProps: (index: number) => {
    draggable: true;
    onDragStart: (e: ReactDragEvent) => void;
    onDragOver: (e: ReactDragEvent) => void;
    onDragEnd: () => void;
    onDrop: (e: ReactDragEvent) => void;
    className: string;
  };
} {
  const [state, setState] = useState<{ from: number | null; over: number | null }>({ from: null, over: null });
  return {
    // 每行返回一套 DnD 事件；拖拽中/落点用 class 给线条反馈（不做色块）。
    dragProps: (index: number) => ({
      draggable: true,
      onDragStart: (e) => {
        setState({ from: index, over: null });
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
      },
      onDragOver: (e) => {
        if (state.from === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setState((s) => (s.over === index ? s : { ...s, over: index }));
      },
      onDragEnd: () => setState({ from: null, over: null }),
      onDrop: (e) => {
        e.preventDefault();
        if (state.from !== null && state.from !== index) onReorder(state.from, index);
        setState({ from: null, over: null });
      },
      className: [
        state.from === index ? ' dragging' : '',
        state.over === index && state.from !== null && state.from !== index ? ' drop' : '',
      ].filter(Boolean).join(''),
    }),
  };
}

/** 拖拽手柄：只给这一颗元素 draggable，行本身不拖（避免和点选抢事件）。 */
export function Grip({ label = '拖拽换序' }: { label?: string }) {
  return (
    <span className="dbd-grip" aria-label={label} title={label}>
      <Icon name="grip" size="sm" />
    </span>
  );
}
