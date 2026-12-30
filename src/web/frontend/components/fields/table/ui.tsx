// table 字段控件共用的小件：列类型图标 / 文案、单元格输入控件、搜索框、列表键盘导航、
// 可搜索的字段选择器（D4 / E7：筛选 / 排序 / 分组 共用同一个组件，不复制三份）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import type { IconName } from '../../../asset/icon/index.tsx';
import { Popover } from '../../ui/popover.tsx';
import type { PopoverAnchor } from '../../ui/popover.tsx';

export const TYPE_LABEL: Record<string, string> = {
  text: '文本', textarea: '长文本', number: '数字', bool: '勾选',
  select: '单选', date: '日期', month: '月份', tags: '多选',
};

export const TYPE_ICON: Record<string, IconName> = {
  text: 'type-text', textarea: 'type-textarea', number: 'type-number', bool: 'type-bool',
  select: 'type-select', date: 'type-date', month: 'type-month', tags: 'type-tags',
};

export function iconOfCol(col: { computed?: boolean; type?: string } | null | undefined): IconName {
  if (col?.computed) return 'type-formula';
  return TYPE_ICON[String(col?.type || 'text')] || 'type-text';
}

export function ColumnIcon({ col, className }: { col: { computed?: boolean; type?: string } | null | undefined; className?: string }) {
  return <Icon name={iconOfCol(col)} size="lg" className={`tbl-colicon${className ? ` ${className}` : ''}`} />;
}

export const alignOf = (col: any) => col.align || (col.type === 'number' ? 'right' : (col.type === 'bool' ? 'center' : 'left'));

export function cellText(col: any, v: any) {
  if (v === null || v === undefined) return '';
  if (col.type === 'tags') return Array.isArray(v) ? v.join('、') : String(v);
  return String(v);
}

/** 单选胶囊的默认配色（任务 #210，照飞书实测）：8 个 pastel 底色按选项顺序轮转；
 *  视图「填色」（G8）里用户显式配的色（colorMap）优先，覆盖这里的默认色。 */
export const PILL_TONES = ['#e0e9ff', '#fee7cd', '#caeffc', '#d0f5ce', '#efe6fe', '#c4f2ec', '#faedc2', '#fee3e2'];

export function pillToneClass(col: any, opt: string): string {
  const opts: string[] = Array.isArray(col?.options) ? col.options : [];
  const i = opts.indexOf(opt);
  return `tf-tone-${(i < 0 ? 0 : i) % PILL_TONES.length}`;
}

/** 单元格的填色 token（G8）：按 select 列选项 → view.colors[colKey][value]。 */
export function fillClassOf(col: any, value: any, colors?: Record<string, Record<string, string>>): string {
  if (!colors || col?.type !== 'select') return '';
  const v = value === null || value === undefined ? '' : String(value);
  if (!v) return '';
  const token = colors[col.key]?.[v];
  return token ? ` tbl-fill-${token}` : '';
}

interface CellInputProps {
  col: any;
  value: any;
  mask: boolean;
  cellRef: string;
  onPatch: (v: any) => void;
  onEnter?: () => void;
  onArrow?: (dir: number) => void;
  /** select 列：选项 → 颜色 token（G8 填色下，胶囊也用同一套色）。 */
  colorMap?: Record<string, string>;
  /** select 列：查找或创建选项（把新选项加进列定义并选中，任务 #209）。 */
  onCreateOption?: (label: string) => void;
  /** 空值提示（记录详情用飞书文案「请选择选项 / 请输入内容」，主表保持无占位）。 */
  emptyText?: string;
  /** 文本 / 数字输入框的 placeholder（主表不传）。 */
  placeholder?: string;
}

/**
 * 单选格（任务 #209，照飞书截图）：胶囊 + × 清空，点开可搜索下拉「查找或创建选项」，
 * 选项是带颜色的胶囊、当前项打勾；不在候选里的值显示「（不在候选里）」并保留原值（D2）。
 */
function SelectCell({ col, value, cellRef, onPatch, onEnter, onArrow, colorMap, onCreateOption, emptyText = '（未选）' }: {
  col: any;
  value: any;
  cellRef: string;
  onPatch: (v: any) => void;
  onEnter?: () => void;
  onArrow?: (dir: number) => void;
  colorMap?: Record<string, string>;
  onCreateOption?: (label: string) => void;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [q, setQ] = useState('');
  const v = value === null || value === undefined ? '' : String(value);
  const opts = useMemo<string[]>(() => col.options || [], [col.options]);
  const custom = v !== '' && !opts.includes(v);
  const fillOf = (opt: string) => {
    const token = colorMap?.[opt];
    return token ? ` tbl-fill-${token}` : ` ${pillToneClass(col, opt)}`;
  };
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pick = (opt: string) => { onPatch(opt); setOpen(false); };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return opts.filter((o) => !needle || o.toLowerCase().includes(needle));
  }, [opts, q]);
  const createLabel = q.trim();
  const canCreate = !!createLabel && !opts.some((o) => o.toLowerCase() === createLabel.toLowerCase());
  const total = shown.length + (canCreate ? 1 : 0);
  const nav = useListNav(total, (i) => {
    if (i < shown.length) { pick(shown[i]); return; }
    if (onCreateOption && canCreate) { onCreateOption(createLabel); setOpen(false); }
  });
  const openPicker = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, top: r.top, bottom: r.bottom, right: r.right });
    setQ('');
    nav.setActive(-1);
    setOpen(true);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); return; }
    if (e.key === 'ArrowDown' && e.altKey && onArrow) { e.preventDefault(); onArrow(1); return; }
    if (e.key === 'ArrowUp' && e.altKey && onArrow) { e.preventDefault(); onArrow(-1); }
  };

  // 下拉宽度照飞书：不窄于 168，跟单元格同宽（单元格更宽时取单元格宽）。
  const cellW = anchor?.right && anchor?.left ? Math.round(anchor.right - anchor.left) : 0;
  const dropW = Math.min(280, Math.max(168, cellW));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-cell={cellRef}
        data-popover-ignore=""
        className={`tf-input tf-selectcell${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={v ? v : emptyText}
        onKeyDown={onKeyDown}
        onClick={() => (open ? setOpen(false) : openPicker())}
      >
        {v === '' ? <span className="tf-select-empty">{emptyText}</span> : (
          <span className={`tf-pill${custom ? ' bad' : ''}${fillOf(v)}`}>
            <span className="tf-pill-label">{custom ? `${v}（不在候选里）` : v}</span>
            <span
              role="button"
              tabIndex={-1}
              className="tf-pill-x"
              title="清空"
              aria-label="清空选项"
              onClick={(e) => { e.stopPropagation(); onPatch(''); }}
            >
              <Icon name="x" size="sm" />
            </span>
          </span>
        )}
        <span className="tf-select-caret" aria-hidden><Icon name="chevron" size="sm" /></span>
      </button>
      {open && anchor ? (
        <Popover anchor={anchor} onClose={() => setOpen(false)} width={dropW} label="选择选项" className="tbl-selectpop">
          <div className="tf-pick">
            <SearchBox
              value={q}
              onChange={(next) => { setQ(next); nav.reset(); }}
              placeholder="查找或创建选项"
              onKeyDown={nav.onKeyDown}
            />
            <div className="tf-pick-list" role="listbox" aria-label="选项">
              {shown.map((opt, i) => (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={v === opt}
                  className={`tf-optrow${nav.active === i ? ' active' : ''}`}
                  data-tf-option={opt}
                  onClick={() => pick(opt)}
                  onMouseEnter={() => nav.setActive(i)}
                >
                  <span className={`tf-pill${fillOf(opt)}`}>{opt}</span>
                </button>
              ))}
              {canCreate ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className={`tf-optrow tf-optcreate${nav.active === shown.length ? ' active' : ''}`}
                  data-tf-create-option={createLabel}
                  onClick={() => { onCreateOption?.(createLabel); setOpen(false); }}
                  onMouseEnter={() => nav.setActive(shown.length)}
                >
                  <Icon name="plus" size="sm" />
                  <span className="tbl-rowlabel nowrap">创建选项「{createLabel}」</span>
                </button>
              ) : null}
              {!shown.length && !canCreate ? <div className="tbl-empty hint">没有匹配的选项</div> : null}
            </div>
          </div>
        </Popover>
      ) : null}
    </>
  );
}

/** 一格输入控件（主表单元格与记录详情共用同一套控件，只是布局不同）。 */
export function CellInput({ col, value, mask, cellRef, onPatch, onEnter, onArrow, colorMap, onCreateOption, emptyText, placeholder }: CellInputProps) {
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); return; }
    if (e.key === 'ArrowDown' && e.altKey && onArrow) { e.preventDefault(); onArrow(1); return; }
    if (e.key === 'ArrowUp' && e.altKey && onArrow) { e.preventDefault(); onArrow(-1); }
  };
  const common: any = { 'data-cell': cellRef, onKeyDown };

  if (col.type === 'bool') {
    const checked = value === true || value === 'true' || value === '是' || value === 1 || value === '1';
    return (
      <label className="tf-bool" title={checked ? '是（点击改成否）' : '否（点击改成是）'}>
        <input {...common} className="tf-check" type="checkbox" checked={checked} onChange={(e) => onPatch(e.target.checked)} />
      </label>
    );
  }

  if (col.type === 'select') {
    return (
      <SelectCell
        col={col}
        value={value}
        cellRef={cellRef}
        onPatch={onPatch}
        onEnter={onEnter}
        onArrow={onArrow}
        colorMap={colorMap}
        onCreateOption={onCreateOption}
        emptyText={emptyText}
      />
    );
  }

  if (col.type === 'number') {
    return (
      <input {...common} type="number" step="any" placeholder={placeholder} className="tf-input num" value={cellText(col, value)} onChange={(e) => onPatch(e.target.value)} />
    );
  }

  if (col.type === 'date' || col.type === 'month') {
    return <input {...common} type={col.type} placeholder={placeholder} className="tf-input" value={cellText(col, value)} onChange={(e) => onPatch(e.target.value)} />;
  }

  return (
    <input
      {...common}
      type={col.sensitive && mask ? 'password' : 'text'}
      autoComplete="off"
      className="tf-input"
      placeholder={placeholder}
      value={cellText(col, value)}
      title={cellText(col, value)}
      onChange={(e) => onPatch(e.target.value)}
    />
  );
}

/** 浮层里的搜索框（B3）：放大镜 + 输入即过滤；打开浮层时自动聚焦。 */
export function SearchBox({ value, onChange, placeholder = '搜索', ariaLabel, autoFocus = true, onKeyDown }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** 无障碍名称；默认沿用 placeholder。视觉 placeholder 照飞书统一为「搜索」时，这里仍可写清「搜索什么」。 */
  ariaLabel?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return undefined;
    const id = requestAnimationFrame(() => ref.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [autoFocus]);
  return (
    <div className="tbl-search">
      <Icon name="search" size="lg" className="tbl-search-ico" />
      <input
        ref={ref}
        type="text"
        className="tbl-search-input"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {value ? (
        <button type="button" className="tbl-search-clear" title="清空搜索" aria-label="清空搜索" onClick={() => onChange('')}>
          <Icon name="x" size="sm" />
        </button>
      ) : null}
    </div>
  );
}

/** ↑↓ 移动高亮、Enter 选中（B4）。`count` 是当前可见项数；过滤词变化时调用 reset。 */
export function useListNav(count: number, onPick: (index: number) => void) {
  // 初始不高亮任何一项（照飞书：列表打开时没有"默认选中第一行"的底色）；↑↓ / hover 后才出现高亮。
  const [active, setActive] = useState(-1);
  useEffect(() => { setActive((cur) => (cur >= count ? -1 : cur)); }, [count]);
  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLElement>) => {
    if (!count) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((cur) => (cur + 1 + count) % count); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((cur) => (cur <= 0 ? count - 1 : cur - 1)); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0 && active < count) onPick(active);
    }
  }, [active, count, onPick]);
  return { active, setActive, reset: () => setActive(-1), onKeyDown };
}

export interface PickerColumn { key: string; label: string; type?: string; computed?: boolean }

/**
 * 可搜索的字段选择列表（D4 / E7）：搜索框 + 行（类型图标 + 字段名 + 当前项打勾）。
 * 筛选 / 排序 / 分组 共用这一份；exclude 里的列不出现（排序里同一列不能加两次）。
 */
export function FieldPickerList({ columns, value, onPick, exclude, query, onQuery, placeholder = '搜索', check = true }: {
  columns: PickerColumn[];
  value?: string;
  onPick: (key: string) => void;
  exclude?: string[];
  query: string;
  onQuery: (q: string) => void;
  placeholder?: string;
  check?: boolean;
}) {
  const shown = useMemo(() => {
    const excluded = new Set(exclude || []);
    const needle = query.trim().toLowerCase();
    return columns.filter((c) => {
      if (excluded.has(c.key)) return false;
      if (!needle) return true;
      return `${c.label} ${c.key}`.toLowerCase().includes(needle);
    });
  }, [columns, exclude, query]);
  const nav = useListNav(shown.length, (i) => onPick(shown[i].key));
  return (
    <div className="tbl-picklist">
      <SearchBox value={query} onChange={(v) => { onQuery(v); nav.reset(); }} placeholder={placeholder} ariaLabel="搜索字段" onKeyDown={nav.onKeyDown} />
      <div className="tbl-rows" role="listbox" aria-label={placeholder}>
        {shown.map((c, i) => (
          <button
            key={c.key}
            type="button"
            role="option"
            aria-selected={check && value === c.key}
            className={`tbl-row${nav.active === i ? ' active' : ''}`}
            data-tbl-pick={c.key}
            onClick={() => onPick(c.key)}
            onMouseEnter={() => nav.setActive(i)}
          >
            <span className="tbl-grip-space" />
            <ColumnIcon col={c} />
            <span className="tbl-rowlabel nowrap">{c.label}</span>
            <span className="tbl-rowkey mono nowrap">{c.key}</span>
            <span className="tbl-check">{check && value === c.key ? <Icon name="check" size="sm" /> : null}</span>
          </button>
        ))}
        {!shown.length ? <div className="tbl-empty hint">没有匹配的字段</div> : null}
      </div>
    </div>
  );
}

/** 列表行里的开关（眼睛 / 密文等）。 */
export function Toggle({ on, onChange, label, title, disabled }: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={title || label}
      disabled={disabled}
      className={`tbl-toggle${on ? ' on' : ''}`}
      onClick={(e) => { e.stopPropagation(); onChange(!on); }}
    >
      <span className="tbl-toggle-knob" />
    </button>
  );
}

/** 行内的图标按钮（列表行尾的 ⋯ / 眼睛等）。 */
export function IconButton({ name, label, title, onClick, className = '', disabled }: {
  name: IconName;
  label: string;
  title?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`tbl-iconbtn ${className}`}
      title={title || label}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick(e); }}
    >
      <Icon name={name} size="lg" />
    </button>
  );
}

export function RowShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`tbl-row ${className}`}>{children}</div>;
}
