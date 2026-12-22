// 自适应高度 textarea：所见即所得，填多少显示多少。
// 被 textarea 字段与图文（md）字段共用，所以单独一盏文件——两处必须同一套手感。
import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * - 初始 `minRows` 行（避免空字段塌成一坨）；输入后按 scrollHeight 撑开
 * - `resize: none` + `overflow: hidden` 关掉浏览器默认的拖拽手柄与滚动条（自适应时两者会打架）
 * - reset 'auto' → 测 scrollHeight → 设回：删字时能正确回缩，而不是黏在上一次的高
 * - 用 useLayoutEffect 而非 useEffect，避免一帧的「旧高度 + 新内容」闪一下
 * - 全局 `* { box-sizing: border-box }` 下 style.height 含上下边框、scrollHeight 不含：
 *   不把边框补回来，最后一行会被裁掉 2px（任务 #145：注释「被遮蔽」的另一半原因）
 * - 宽度变化（切 Peek 形态 / 拖分栏 / 窗口缩放）只改换行不改值，用 ResizeObserver 重排；
 *   只盯宽度，避免自设高度触发循环
 * - `textareaRef` 供图文字段读光标位置；其余 props 透传（onPaste 等）
 */
export function AutoTextarea({
  value, onChange, minRows = 2, placeholder, disabled, maxLength, maxHeight, textareaRef, ...rest
}: any) {
  const ref = useRef<any>(null);
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const h = el.scrollHeight;
    const border = el.offsetHeight - el.clientHeight;
    // maxHeight 用于长文（图文 SOP 动辄几百行）：不封顶的话 auto-height 会把
    // 整页撑到几千像素，下面的预览和图库全被推到看不见的地方。
    const capped = maxHeight ? Math.min(h, maxHeight) : h;
    el.style.height = `${capped + border}px`;
    el.style.overflowY = maxHeight && h > maxHeight ? 'auto' : 'hidden';
  }, [maxHeight]);
  useLayoutEffect(() => { fit(); }, [value, maxHeight, fit]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === lastWidth) return;
      lastWidth = el.clientWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);
  return (
    <textarea
      {...rest}
      ref={(el) => {
        ref.current = el;
        if (textareaRef) textareaRef.current = el;
      }}
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
      rows={minRows}
      placeholder={placeholder}
      disabled={disabled}
      maxLength={maxLength}
      style={{ resize: 'none', overflow: 'hidden', width: '100%', ...(rest.style || {}) }}
    />
  );
}
