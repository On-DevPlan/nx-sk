// 拖拽时的**边缘自动滚动**：指针贴近可滚动容器（或窗口）的上下/左右边缘时，把它滚起来。
//
// 为什么需要：原生 HTML5 拖放只在**窗口**边缘自动滚（各浏览器行为还不一致），
// 条目正文常常在一个独立的滚动列里——拖一个字段从第一组到第三组，不滚就够不着。
// 形状取自 pragmatic-drag-and-drop 的 `@atlaskit/pragmatic-drag-and-drop-auto-scroll`：
// 指针位置驱动一个 rAF 循环，按「离边缘多近」给速度。
//
// 只在拖拽进行时跑（引擎的 dragover 喂坐标、finish 时 stop），平时零开销。

const EDGE = 64; // 离边缘多少像素开始滚
const MAX_STEP = 22; // 贴边时每帧滚多少

function scrollableOf(target: EventTarget | null): { el: Element | null; win: boolean } {
  let el = target instanceof Element ? target : null;
  for (let i = 0; el && i < 12; i += 1) {
    const cs = getComputedStyle(el);
    const canY = /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const canX = /(auto|scroll|overlay)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (canY || canX) return { el, win: false };
    el = el.parentElement;
  }
  const doc = document.scrollingElement;
  if (doc && (doc.scrollHeight > window.innerHeight + 1 || doc.scrollWidth > window.innerWidth + 1)) return { el: doc, win: true };
  return { el: null, win: false };
}

function edgeStep(distance: number): number {
  if (distance >= EDGE) return 0;
  return MAX_STEP * (1 - Math.max(0, distance) / EDGE);
}

export function createAutoScroll() {
  let x = 0;
  let y = 0;
  let target: EventTarget | null = null;
  let raf = 0;
  let active = false;

  const step = () => {
    raf = 0;
    if (!active) return;
    const { el, win } = scrollableOf(target);
    if (el) {
      const r = win
        ? { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth }
        : el.getBoundingClientRect();
      const dy = y - r.top < EDGE ? -edgeStep(y - r.top) : edgeStep(r.bottom - y);
      const dx = x - r.left < EDGE ? -edgeStep(x - r.left) : edgeStep(r.right - x);
      if (dy) el.scrollTop += dy;
      if (dx) el.scrollLeft += dx;
    }
    raf = requestAnimationFrame(step);
  };

  return {
    update(nx: number, ny: number, t: EventTarget | null) {
      x = nx; y = ny; target = t;
      active = true;
      if (!raf) raf = requestAnimationFrame(step);
    },
    stop() {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
