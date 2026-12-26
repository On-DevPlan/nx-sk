// 全站唯一的「带 filter 的选项列表」（任务 #156）。
//
// 口径（用户原话）：
//   · **是列表就必须提供 filter**——类型、分组、字段这类一长串选项，靠眼睛扫比打两个字慢；
//   · 中间是列表，**最后一个元素是「添加 / 确认这个元素」**的动作行；
//   · 视觉走边框线条风：不铺色块、不投影容器，悬浮只给一层浅底（--hover）；
//   · 容器自适应高度，不裁切内容（没有内层滚动压住最后一行）。
//
// 为什么单独一个组件：条目页的「添加字段」与文档块的「转换类型」是同一件事——
// 从一长串带图标的选项里挑一个。两处各写一份，filter / 键盘 / 空态的细节就会漂。
// 本组件不认识字段类型：图标与文案都由调用方给，加一种类型时这里零改动。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '../../asset/icon/index.tsx';

export interface PickerItem {
  /** 选项标识（字段类型 / 分组 key）。 */
  key: string;
  /** 给人看的名字。 */
  label: string;
  /** 名字前面的 SVG 字形（`asset/icon` 下的图标，不在这里画）。 */
  icon?: ReactNode;
  /** filter 时额外匹配的关键词（英文别名 / 内部 id）。 */
  keywords?: string;
}

export interface PickerAction {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}

/**
 * 选项列表：顶部 filter、中间选项、底部一行动作。
 *
 * 键盘：↑/↓ 在**筛选后的**选项里移动，Enter 选中当前项，Esc 交回调用方（关浮层 / 清空搜索）。
 * 选中高亮只换字色与勾选图标，悬浮/键盘导航用浅底，不铺色块。
 */
export default function FilterPicker({
  items,
  value,
  onPick,
  action,
  ariaLabel,
  placeholder = '筛选…',
  emptyText = '没有匹配的项',
  autoFocus = false,
  filterMin = 0,
}: {
  items: PickerItem[];
  /** 当前值（可空）：命中的那一行标出来。 */
  value?: string;
  onPick: (key: string) => void;
  /** 最后一行：添加 / 确认这个元素。不给就只有列表。 */
  action?: PickerAction;
  /** filter 输入框的无障碍名（同时作为 placeholder 的补充）。 */
  ariaLabel: string;
  placeholder?: string;
  emptyText?: string;
  autoFocus?: boolean;
  /** 选项少于这个数时不显示 filter（只有一两个选项时 filter 是噪音）。 */
  filterMin?: number;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!needle) return items;
    return items.filter((it) => `${it.label} ${it.key} ${it.keywords || ''}`.toLowerCase().includes(needle));
  }, [items, needle]);

  // 筛掉之后原下标可能越界：回到第一项，避免 Enter 选到看不见的东西。
  useEffect(() => { setActive(0); }, [needle, items.length]);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // 键盘移动时把当前行滚进视野（列表可能比弹窗高）。
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const showFilter = items.length > Math.max(filterMin, 1);
  const pick = (key: string) => onPick(key);

  return (
    <div className="fpick">
      {showFilter ? (
        <div className="fpick-filter">
          <Icon name="search" size="sm" className="fpick-filter-icon" />
          <input
            ref={inputRef}
            className="fpick-filter-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            onKeyDown={(e) => {
              // 中文输入法里选词的 Enter / 方向键不是「确认 / 移动」：整段交还输入法。
              if ((e.nativeEvent as unknown as { isComposing?: boolean }).isComposing) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, Math.max(shown.length - 1, 0)));
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
                return;
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                const hit = shown[active];
                if (hit) pick(hit.key);
                else if (action && !action.disabled) action.onClick();
                return;
              }
              if (e.key === 'Escape' && q) {
                e.stopPropagation();
                setQ('');
              }
            }}
          />
        </div>
      ) : null}
      {/* 列表与 filter 输入框的 aria-label 必须不同：同名会让「按名字定位」两个都命中。 */}
      <div className="fpick-list" ref={listRef} role="listbox" aria-label={`${ariaLabel}列表`}>
        {shown.length ? shown.map((it, i) => (
          <button
            type="button"
            key={it.key}
            data-idx={i}
            role="option"
            aria-selected={it.key === value}
            className={`fpick-row${it.key === value ? ' on' : ''}${i === active ? ' active' : ''}`}
            title={it.label}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(it.key)}
          >
            {it.icon ? <span className="fpick-row-icon">{it.icon}</span> : null}
            <span className="fpick-row-label nowrap">{it.label}</span>
            {it.key === value ? <Icon name="check" size="sm" className="fpick-row-check" /> : null}
          </button>
        )) : <div className="fpick-empty hint">{emptyText}</div>}
      </div>
      {/* 最后一行 = 「添加 / 确认这个元素」：视觉上贴着列表末行，但不进 listbox——
          listbox 里只该有 option，动作按钮塞进去会让读屏把「添加」念成一个可选项。
          它也不随列表滚动：主操作任何时刻都在原位。 */}
      {action ? (
        <button
          type="button"
          className="fpick-action"
          disabled={action.disabled}
          title={action.title || action.label}
          onClick={action.onClick}
        >
          <span className="fpick-row-icon">{action.icon || <Icon name="plus" size="sm" />}</span>
          <span className="fpick-row-label nowrap">{action.label}</span>
        </button>
      ) : null}
    </div>
  );
}
