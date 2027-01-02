// 文档模式 @ 提及菜单（任务 #218）：在文字块里输入 `@` 弹出的页面（条目）搜索结果。
//
// 搜索走 reference 字段同一个后端（GET /api/resources/search?scope=reference&kind=entry）：
// 底层就是「资源引用」的检索面板，只是入口换成了正文里的 @ 语法。
// 弹层 portal 到 body（fixed 定位在输入框下方），键盘（↑↓ / Enter / Tab / Esc）与鼠标都能选。
import { createPortal } from 'react-dom';

export interface DocMentionHit {
  locator: string;
  kind: string;
  title: string;
  subtitle: string;
  entryId?: string;
}

export interface DocMentionAnchor {
  left: number;
  top: number;
  bottom: number;
}

export interface DocMentionMenuProps {
  anchor: DocMentionAnchor;
  items: DocMentionHit[];
  activeIndex: number;
  query: string;
  loading?: boolean;
  onHover: (index: number) => void;
  onPick: (hit: DocMentionHit) => void;
}

const MENU_W = 320;

export default function DocMentionMenu({
  anchor, items, activeIndex, query, loading = false, onHover, onPick,
}: DocMentionMenuProps) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const left = Math.max(8, Math.min(Math.round(anchor.left), vw - MENU_W - 8));
  const maxH = 280;
  const below = anchor.bottom + 6;
  const top = below + maxH > vh - 8 ? Math.max(8, anchor.top - maxH - 6) : below;
  return createPortal(
    <div
      className="doc-mention-menu src-mention-menu"
      role="listbox"
      aria-label="链接到页面（搜索条目）"
      data-doc-mention-menu="1"
      style={{ left, top, width: MENU_W }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length ? items.map((hit, i) => (
        <button
          key={`${hit.locator}-${i}`}
          type="button"
          role="option"
          aria-selected={i === activeIndex}
          className={`doc-mention-item src-mention-item${i === activeIndex ? ' active' : ''}`}
          data-mention-locator={hit.locator}
          onMouseEnter={() => onHover(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(hit)}
        >
          <span className="doc-mention-item-label src-mention-item-label">{hit.title || '（无标题）'}</span>
          <span className="doc-mention-item-sub src-mention-item-intro">
            {hit.kind === 'entry' ? '页面' : hit.kind}{hit.subtitle ? ` · ${hit.subtitle}` : ''}
          </span>
        </button>
      )) : (
        <div className="doc-mention-empty src-mention-empty">
          {loading ? '正在搜索…' : query ? `没有匹配「${query}」的页面` : '还没有可链接的页面'}
        </div>
      )}
    </div>,
    document.body,
  );
}
