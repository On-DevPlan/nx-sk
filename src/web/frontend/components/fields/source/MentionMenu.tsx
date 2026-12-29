// 任务输入框里打 @ 弹出的 file 字段选择菜单（任务 #200）。
//
// 为什么 portal 到 body：输入框长在卡片正文 / Peek 抽屉的 overflow 容器里，菜单贴着光标弹出时
// 会被容器裁掉（与附件悬浮预览同一个坑，见 FilePreview.tsx）。这里 fixed 定位在光标附近，
// 键盘（↑↓ / Enter / Tab / Esc）与鼠标都能选。
import { createPortal } from 'react-dom';
import type { MentionField } from './mentionFields.ts';

export interface MentionMenuAnchor {
  left: number;
  top: number;
  bottom: number;
}

export interface MentionMenuProps {
  anchor: MentionMenuAnchor;
  items: MentionField[];
  activeIndex: number;
  /** 有没有输入关键字（用于空结果时给不同提示）。 */
  query: string;
  onHover: (index: number) => void;
  onPick: (field: MentionField) => void;
}

const MENU_W = 300;

export default function MentionMenu({ anchor, items, activeIndex, query, onHover, onPick }: MentionMenuProps) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const left = Math.max(8, Math.min(Math.round(anchor.left), vw - MENU_W - 8));
  const preferBelow = anchor.bottom;
  const maxH = 260;
  const top = preferBelow + maxH > vh - 8 ? Math.max(8, anchor.top - maxH - 6) : preferBelow + 6;
  return createPortal(
    <div
      className="src-mention-menu"
      role="listbox"
      aria-label="提及当前条目的 file 字段"
      style={{ left, top, width: MENU_W }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length ? items.map((f, i) => (
        <button
          key={f.key}
          type="button"
          role="option"
          aria-selected={i === activeIndex}
          className={`src-mention-item${i === activeIndex ? ' active' : ''}`}
          data-mention-key={f.key}
          onMouseEnter={() => onHover(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(f)}
        >
          <span className="src-mention-item-label">@{f.label}</span>
          <span className="src-mention-item-intro">{f.intro}</span>
        </button>
      )) : (
        <div className="src-mention-empty">
          {query ? `没有匹配「${query}」的 file 字段` : '当前条目还没有 file 字段'}
        </div>
      )}
    </div>,
    document.body,
  );
}
