// 侧栏滑动指示器（任务 #175，对照视频「① 滑动式选中指示器」）。
//
// 口径：
//   - 一块高亮药丸（.sb-ind，底色 --sb-selected + 左侧 accent 细条）跟着当前选中行走：
//     切换选中时只改 transform / width / height，过渡交给 CSS，视觉上是高亮块一路滑过去，
//     而不是旧行背景消失、新行背景突然出现。
//   - 指示器是滚动容器里的绝对定位子元素（pointer-events: none），位置从选中行的
//     getBoundingClientRect 相对容器换算（含 scrollTop/scrollLeft 与边框），滚动时跟着内容走。
//   - 选中行不存在（没选中 / 被搜索筛掉 / 容器隐藏）时卸载指示器；重新出现时直接落位，
//     不从旧位置飞过来（重挂 = 零过渡）。
//   - 树展开 / 收起走 antd 的 collapse motion（约 0.2s）：量一次不够，量完再追 FOLLOW_MS，
//     让指示器跟着行下落到位；ResizeObserver 兜住拖动侧栏宽度 / 布局变化。
import { useLayoutEffect, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';

export interface IndicatorGeom {
  top: number;
  left: number;
  width: number;
  height: number;
  /** 选中行是叶子（文档）行：#60 子条目选中用更浅的 --sb-selected-leaf，药丸要跟着分档。 */
  leaf: boolean;
}

/** 折叠动画尾随时长（ms）：antd motionDurationMid 0.2s + 余量。 */
const FOLLOW_MS = 320;

/**
 * 盯住 containerRef 里第一个 activeSelector 行，返回它相对容器的几何。
 * signal 是重新测量的触发令牌（选中项 / 展开态 / 搜索 / 可见性变化时换引用）。
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  signal: unknown,
): IndicatorGeom | null {
  const [geom, setGeom] = useState<IndicatorGeom | null>(null);
  useLayoutEffect(() => {
    void signal;
    const box = containerRef.current;
    if (!box) return undefined;
    let dead = false;
    let raf = 0;
    const measure = () => {
      if (dead) return;
      const row = box.querySelector<HTMLElement>(activeSelector);
      if (!row) { setGeom(null); return; }
      const br = box.getBoundingClientRect();
      const rr = row.getBoundingClientRect();
      // 行不存在尺寸（容器 display:none，例如收起态还没展开）时量不到真几何，先隐藏
      if (!rr.height || !rr.width) { setGeom(null); return; }
      const next: IndicatorGeom = {
        top: Math.round(rr.top - br.top + box.scrollTop - box.clientTop),
        left: Math.round(rr.left - br.left + box.scrollLeft - box.clientLeft),
        width: Math.round(rr.width),
        height: Math.round(rr.height),
        leaf: row.classList.contains('ant-tree-treenode-leaf'),
      };
      setGeom((prev) => (
        prev && prev.top === next.top && prev.left === next.left
        && prev.width === next.width && prev.height === next.height
        && prev.leaf === next.leaf ? prev : next
      ));
    };
    const until = performance.now() + FOLLOW_MS;
    const tick = () => {
      measure();
      if (!dead && performance.now() < until) raf = requestAnimationFrame(tick);
    };
    tick();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(box);
    window.addEventListener('resize', measure);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef, activeSelector, signal]);
  return geom;
}

/** 指示器本体：只挂载在量到几何时（重挂 = 零过渡直接落位）。 */
export function SlidingIndicator({ geom }: { geom: IndicatorGeom | null }) {
  if (!geom) return null;
  const style: CSSProperties = {
    transform: `translate(${geom.left}px, ${geom.top}px)`,
    width: geom.width,
    height: geom.height,
  };
  return <span className={`sb-ind${geom.leaf ? ' sb-ind-leaf' : ''}`} style={style} aria-hidden="true" />;
}
