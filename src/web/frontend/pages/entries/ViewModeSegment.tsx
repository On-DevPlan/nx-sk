// 任务 #88：三种呈现（卡片 / 文档 / 画布）的**一个**分段控件。
//
// 主人原话：「三种视图切换的开关在一个 button 中，胶囊切换到一种模式，要灰色浅底 + 选白底，圆角」。
// 所以这里不是三个散按钮，是一个视觉整体：胶囊底 + 三段，选中段白底（--paper），
// 未选中段灰浅底（--soft-2），圆角走 999px 的胶囊圆角——只用既有 token，不引入新色值。
//
// 无障碍：三段是三个可聚焦的按钮（不是假控件），带 aria-pressed；
// 左右方向键在段之间移动焦点（分段控件的常规键盘操作）。
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { VIEW_MODE_SEGMENTS } from './useEntryViewMode.ts';
import type { EntryViewMode } from './useEntryViewMode.ts';

export default function ViewModeSegment({
  value,
  onChange,
  className,
  label = '呈现方式',
}: {
  /** 当前呈现（与服务端真值一致的那一份由调用方决定）。 */
  value: EntryViewMode;
  /** 选中某一段（画面立即变，落盘在后台）。 */
  onChange: (next: EntryViewMode) => void;
  className?: string;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  /** 左右方向键：焦点移到相邻段（不改变选中，选中仍由点击/回车决定）。 */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.view-seg-item') || []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = e.key === 'ArrowRight' ? at + 1 : at - 1;
    if (next < 0 || next >= items.length) return;
    e.preventDefault();
    items[next].focus();
  };

  return (
    <div
      ref={ref}
      className={`view-seg${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {VIEW_MODE_SEGMENTS.map((s) => (
        <button
          key={s.mode}
          type="button"
          className={`view-seg-item${value === s.mode ? ' is-on' : ''}`}
          aria-pressed={value === s.mode}
          title={s.hint}
          onClick={() => onChange(s.mode)}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
