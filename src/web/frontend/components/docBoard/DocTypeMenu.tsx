// 文档块类型菜单的弹层内容（任务 #216）：过滤框 + 分组列表 + 键盘选择。
// 挂在 antd Dropdown 的 popupRender 里（保住 .ant-dropdown 外壳与既有测试选择器）。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { FIELD_GLYPHS } from '../fields/index.ts';
import { filterDocMenu, type DocMenuItem } from './menu.ts';

export interface DocTypeMenuProps {
  items: DocMenuItem[];
  /** 当前生效的条目 key（可空）。 */
  activeKey?: string;
  onPick: (item: DocMenuItem) => void;
  onClose: () => void;
}

export default function DocTypeMenu({ items, activeKey, onPick, onClose }: DocTypeMenuProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => filterDocMenu(items, query), [items, query]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('.doc-menu-item.is-active');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, shown.length]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    // 输入法合成期间（拼音上屏的 Enter / 方向键）不处理菜单导航。
    if ((e.nativeEvent as KeyboardEvent).isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) setActive((i) => (i + 1) % shown.length); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) setActive((i) => (i - 1 + shown.length) % shown.length); return; }
    if (e.key === 'Enter') { e.preventDefault(); const it = shown[active]; if (it) onPick(it); return; }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  const groups: Array<{ name: string; items: DocMenuItem[] }> = [];
  for (const it of shown) {
    const g = groups.find((x) => x.name === it.group);
    if (g) g.items.push(it);
    else groups.push({ name: it.group, items: [it] });
  }
  let flatIndex = -1;

  return (
    <div className="doc-slash-menu" onClick={(e) => e.stopPropagation()}>
      <input
        ref={inputRef}
        className="doc-slash-filter"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="筛选块类型…（输入文字过滤）"
        aria-label="筛选块类型"
      />
      <div className="doc-menu-list" ref={listRef} role="listbox" aria-label="块类型">
        {groups.length ? groups.map((g) => (
          <div className="doc-menu-group" key={g.name}>
            <div className="doc-menu-group-title">{g.name}</div>
            {g.items.map((it) => {
              flatIndex += 1;
              const idx = flatIndex;
              const on = it.key === activeKey || idx === active;
              const glyph: ReactNode = it.kind === 'field'
                ? ((FIELD_GLYPHS as Record<string, ReactNode>)[String(it.type)] ?? null)
                : it.glyph;
              return (
                <button
                  key={it.key}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`doc-menu-item${on ? ' is-active' : ''}`}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => onPick(it)}
                >
                  <span className="doc-menu-glyph" aria-hidden>{glyph}</span>
                  <span className="doc-menu-label">{it.label}</span>
                  {it.hint ? <span className="doc-menu-hint" aria-hidden>{it.hint}</span> : null}
                </button>
              );
            })}
          </div>
        )) : <div className="hint pad">没有匹配的块类型</div>}
      </div>
    </div>
  );
}
