// 全局滚动条的**行为层**（视觉在 ./scrollbar.css）：只做一件事——在「真的在滚」的那一拍给
// 滚动容器挂 `data-sb="active"`，停手 SB_HOLD_MS 后摘掉，CSS 靠这个属性做渐显。
//
// 为什么不能纯 CSS：CSS 没有「正在滚动」这类选择器（`animation-timeline: scroll()` 跟的是滚动
// **进度**，不是滚动手势）；伪元素上的 opacity 在 Chromium 不生效，只能过渡 background-color
// ——触发时机仍然必须由 JS 给。
// 用法：installScrollbarFade() 应用级，装一次全站覆盖（App 里已装），不需要给每个容器补样式或包组件。
// 本文件不 import react、不 import css：纯逻辑（含计时续时）在 node 单测里可直接跑。
export const SB_ATTR = 'data-sb';
export const SB_ACTIVE = 'active';
/** 停止滚动后多久摘标记：约等于「手离开滚轮 → 条开始淡出」的停顿。 */
export const SB_HOLD_MS = 700;

/** 全站安装的引用计数（StrictMode 会 mount → unmount → mount，必须计数而不是布尔）。 */
let installed = 0;

/** 只要求元素协议的最小子集：node 单测里用假对象即可，不必造 DOM。 */
export interface ScrollFadeTarget {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface ScrollFader {
  /** 点亮一次。重复调用只**续时**（不会因为调用两次就提前熄灯）。 */
  pulse(el: ScrollFadeTarget): void;
  /** 立即摘掉所有标记并清计时器（卸载 / 测试用）。 */
  clear(): void;
  /** 当前还亮着的容器数（测试与调试用）。 */
  readonly pending: number;
}

/**
 * 造一个「点亮 → 延时熄灭」的调度器。
 * 计时器按容器分别记：多个面板同时滚动互不影响，各自到点各自熄。
 */
export function createScrollFader(holdMs: number = SB_HOLD_MS): ScrollFader {
  const timers = new Map<ScrollFadeTarget, ReturnType<typeof setTimeout>>();

  const off = (el: ScrollFadeTarget): void => {
    timers.delete(el);
    el.removeAttribute(SB_ATTR);
  };

  return {
    pulse(el: ScrollFadeTarget): void {
      const running = timers.get(el);
      if (running !== undefined) clearTimeout(running);
      el.setAttribute(SB_ATTR, SB_ACTIVE);
      timers.set(el, setTimeout(() => off(el), holdMs));
    },
    clear(): void {
      for (const [, t] of timers) clearTimeout(t);
      for (const el of [...timers.keys()]) off(el);
      timers.clear();
    },
    get pending(): number {
      return timers.size;
    },
  };
}

const fader = createScrollFader();

/** 全站安装是否已生效（调试 / 探针用）。 */
export function isScrollFadeInstalled(): boolean {
  return installed > 0;
}

/** 滚动事件的目标归一：元素直接用；页面滚动（target = document）标记落在 <html> 上。 */
function targetOf(e: Event): ScrollFadeTarget | null {
  const t = e.target as Node | null;
  if (!t) return null;
  if (t.nodeType === 1) return t as unknown as ScrollFadeTarget;
  if (t.nodeType === 9) return (t as Document).documentElement;
  return null;
}

/**
 * 应用级安装：document 捕获阶段收全站 scroll —— 侧栏树、正文、弹层、FlexLayout 内部容器、
 * 附件列表一次性全覆盖，**不需要**给每个容器补样式或包组件。
 * 返回卸载函数（React effect 的 cleanup 直接返回它）。
 */
export function installScrollbarFade(): () => void {
  if (typeof document === 'undefined') return () => {};
  installed += 1;
  const onScroll = (e: Event): void => {
    const el = targetOf(e);
    if (el) fader.pulse(el);
  };
  // scroll 不冒泡，只能捕获阶段收；滚轮、拖滑块、键盘、代码 scrollTo 都会派发它，
  // 所以不需要额外监听 pointer/wheel。
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  document.addEventListener('scroll', onScroll, opts);
  return () => {
    document.removeEventListener('scroll', onScroll, opts);
    installed = Math.max(0, installed - 1);
    if (installed === 0) fader.clear();
  };
}
