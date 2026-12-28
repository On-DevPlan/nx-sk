// 附件胶囊的悬浮预览（任务 #192 / #194）：portal 到 body + fixed 按胶囊位置摆。
//
// 为什么 portal：胶囊长在卡片正文（.blk-body）、Peek 抽屉（.source-view-body / .peek）
// 这些 overflow 容器里——贴着胶囊弹的预览会被容器直接裁掉（主页面卡片上向上弹的预览
// 整个落在 .blk-body 外面，等于看不到）。挂到 body 再用 fixed 按胶囊的 getBoundingClientRect
// 定位，容器怎么裁怎么滚都挡不住；也不会被别的面板盖住。
//
// 形态（对齐参考图）：图片看真实缩略图（最大 232×160，object-fit: contain），
// 其它文件看「图标 + 文件名 + 本地 · 大小」；默认弹在胶囊上方，上方放不下就落到下方，
// 横向夹在视口内。预览不吃指针事件（pointer-events: none），鼠标移回胶囊时不会闪。
import { createPortal } from 'react-dom';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';

export interface ChipPreviewAnchor {
  key: string;
  el: HTMLElement;
}

/** 悬浮 / 聚焦某颗胶囊时打开预览；状态只存当前那一颗（换颗 = 换锚点）。 */
export function useChipPreview() {
  const [active, setActive] = useState<ChipPreviewAnchor | null>(null);
  const show = useCallback((key: string, el: Element | null | undefined) => {
    if (!el || !(el instanceof HTMLElement)) return;
    setActive((prev) => (prev && prev.key === key && prev.el === el ? prev : { key, el }));
  }, []);
  const hide = useCallback((key: string) => {
    setActive((prev) => (prev && prev.key === key ? null : prev));
  }, []);
  const clear = useCallback(() => setActive(null), []);
  return { active, show, hide, clear };
}

export interface ChipPreviewProps {
  anchor: ChipPreviewAnchor | null;
  name: string;
  sub: string;
  /** 图片缩略图地址；有它才显示大图预览。 */
  imageUrl?: string;
  isImage?: boolean;
}

export function ChipPreview({ anchor, name, sub, imageUrl, isImage }: ChipPreviewProps) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // 锚点 / 内容一变就同步量一次并摆位（layout effect 在绘制前跑，不会闪到旧坐标）。
  useLayoutEffect(() => {
    if (!anchor) return undefined;
    const place = () => {
      const el = popRef.current;
      if (!el) return;
      if (!anchor.el.isConnected) { setPos(null); return; }
      const a = anchor.el.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const gap = 8;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = a.left;
      if (left + r.width > vw - gap) left = vw - gap - r.width;
      if (left < gap) left = gap;
      let top = a.top - r.height - gap;
      if (top < gap) top = a.bottom + gap;
      if (top + r.height > vh - gap) top = Math.max(gap, vh - gap - r.height);
      setPos({ left: Math.round(left), top: Math.round(top) });
    };
    place();
    // 图片缩略图是异步加载的：加载完卡片高度会变，要重新摆（否则会压住胶囊）。
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null;
    if (ro && popRef.current) ro.observe(popRef.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, name, sub, imageUrl, isImage]);

  if (!anchor) return null;
  const hasImage = !!(imageUrl && isImage !== false);
  return createPortal(
    <div
      ref={popRef}
      className={`src-chip-pop${hasImage ? ' has-image' : ''}`}
      role="tooltip"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
    >
      <div className={`src-file-card${hasImage ? ' has-image' : ''}`}>
        {hasImage ? (
          <img className="src-file-thumb" src={imageUrl} alt={name} />
        ) : (
          <span className="src-file-ico" aria-hidden><Icon name={isImage ? 'image' : 'book'} size="lg" /></span>
        )}
        <span className="src-file-meta">
          <span className="src-file-name">{name}</span>
          <span className="src-file-sub">{sub}</span>
        </span>
      </div>
    </div>,
    document.body,
  );
}
