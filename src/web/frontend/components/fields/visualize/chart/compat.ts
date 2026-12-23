// Chart.js 适配层 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/compat.ts`（图表相关部分）。
//
// 移植约定：每个模块导出一个**自包含函数**（依赖靠参数传入，不引用模块作用域），
// 运行时用 toString() 取源码、按顺序拼进沙箱 iframe 的内联脚本。
// 这样既保留 TS 类型检查，又能让代码原样进 iframe（不依赖打包器的模块作用域）。
//
// 负责三件事：
//   ① 按宿主 CSS 变量给 Chart.js 定默认字体/颜色（主题跟随）；
//   ② 数据集没有指定颜色时自动上色（饼图逐点着色、折线半透明填充）；
//   ③ 主题切换时重算颜色并重绘已有图表。

export function chartCompatModule() {
  const AUTO_COLOR = Symbol('minimax-auto-color');
  const PER_POINT_TYPES = new Set(['pie', 'doughnut', 'polarArea']);
  const CHART_TRANSITION_MS = 400;
  const INITIAL_ANIMATION = Symbol('minimax-initial-animation');
  const adaptedCharts = new WeakSet<object>();
  let probe: HTMLElement | null = null;

  /** 读一个 CSS 变量的实际颜色（探针法：变量可能没定义，要有兜底）。 */
  function resolveColor(variable: string, fallback: string): string {
    if (!probe) {
      probe = document.createElement('span');
      probe.hidden = true;
    }
    if (!probe.isConnected) document.documentElement.appendChild(probe);
    probe.style.color = `var(${variable}, ${fallback})`;
    const value = getComputedStyle(probe).color;
    return value || fallback;
  }

  function readColors(): Record<string, unknown> {
    return {
      chart: [1, 2, 3, 4, 5, 6].map((index) => resolveColor(`--chart-${index}`, '#4f86f7')),
      grid: resolveColor('--chart-grid', '#e5e6e8'),
      axis: resolveColor('--chart-axis', '#8a8d93'),
      foreground: resolveColor('--foreground', '#1d1e20'),
      muted: resolveColor('--muted-foreground', '#6b6e73'),
      background: resolveColor('--background', '#ffffff'),
    };
  }

  function chartGlobal(): any {
    const chart = (window as unknown as { Chart?: any }).Chart;
    return chart && typeof chart.register === 'function' && chart.defaults ? chart : null;
  }

  function withAlpha(color: string, alpha: number): string {
    const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(color);
    return match ? `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${alpha})` : color;
  }

  /** 数据集没写颜色时自动上色；饼图逐点着色，其余按数据集序号取色。 */
  function colorDatasets(chart: any, colors: any, record: (fix: string) => void): void {
    const type = chart.config.type ?? '';
    const datasets = chart.config.data?.datasets ?? [];
    datasets.forEach((dataset: any, index: number) => {
      const auto = dataset[AUTO_COLOR] === true;
      if (!auto && (dataset.backgroundColor !== undefined || dataset.borderColor !== undefined)) return;
      if (!auto) record('chart-colors');
      dataset[AUTO_COLOR] = true;
      if (PER_POINT_TYPES.has(type)) {
        const count = dataset.data?.length ?? 0;
        dataset.backgroundColor = Array.from(
          { length: count },
          (_unused, point: number) => colors.chart[point % colors.chart.length],
        );
        dataset.borderColor = colors.background;
        return;
      }
      const color = colors.chart[index % colors.chart.length];
      dataset.borderColor = color;
      dataset.backgroundColor = type === 'line' || type === 'radar' ? withAlpha(color, 0.15) : color;
    });
  }

  function applyChartDefaults(chart: any, colors: any): void {
    const defaults = chart.defaults;
    const style = getComputedStyle(document.documentElement);
    defaults.font = {
      ...defaults.font,
      family: style.getPropertyValue('--font-sans').trim() || defaults.font?.family,
      size: Number.parseFloat(style.getPropertyValue('--text-xs')) || 12,
    };
    defaults.color = colors.muted;
    defaults.borderColor = colors.grid;
    if (defaults.scale?.grid) defaults.scale.grid.color = colors.grid;
    if (defaults.scale?.ticks) defaults.scale.ticks.color = colors.muted;
    if (defaults.plugins?.tooltip) {
      defaults.plugins.tooltip.backgroundColor = resolveColor('--tooltip-bg', '#1d1e20');
    }
    defaults.responsive = true;
  }

  function applyChartAnimation(chart: any): void {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    chart.defaults.animation = {
      ...chart.defaults.animation,
      duration: reduced ? 0 : CHART_TRANSITION_MS,
      easing: 'easeOutQuart',
    };
  }

  /** 首次挂载时关掉入场动画（首帧直接出图），之后由用户操作触发的更新照常动画。 */
  const noInitialAnimationPlugin = {
    id: 'minimaxNoInitialAnimation',
    afterInit(chart: any) {
      const options = (chart.config.options ??= {});
      chart[INITIAL_ANIMATION] = { had: 'animation' in options, value: options.animation };
      options.animation = false;
    },
    afterRender(chart: any) {
      const saved = chart[INITIAL_ANIMATION];
      if (!saved) return;
      chart[INITIAL_ANIMATION] = null;
      const options = chart.config.options ?? {};
      if (saved.had) options.animation = saved.value;
      else delete options.animation;
    },
  };

  function adaptChartJs(record: (fix: string) => void): boolean {
    const chart = chartGlobal();
    if (!chart || adaptedCharts.has(chart)) return false;
    adaptedCharts.add(chart);
    applyChartDefaults(chart, readColors());
    applyChartAnimation(chart);
    chart.register(noInitialAnimationPlugin, {
      id: 'minimaxTheme',
      beforeUpdate: (instance: any) => colorDatasets(instance, readColors(), record),
    });
    record('chart-defaults');
    return true;
  }

  /** 容器高度为 0 时给个兜底高度（否则图表画不出来）。 */
  function fixChartContainers(record: (fix: string) => void): void {
    const chart = chartGlobal();
    for (const instance of Object.values((chart?.instances ?? {}) as Record<string, any>)) {
      const parent = instance.canvas.parentElement;
      if (!parent || instance.options?.maintainAspectRatio !== false) continue;
      if (parent.getBoundingClientRect().height >= 2) continue;
      parent.style.height = '300px';
      record('chart-height');
    }
  }

  /** 主题/语言变了：重算默认色并重绘所有图表。 */
  function refreshCharts(): void {
    const chart = chartGlobal();
    if (!chart || !adaptedCharts.has(chart)) return;
    const colors = readColors();
    applyChartDefaults(chart, colors);
    for (const instance of Object.values((chart.instances ?? {}) as Record<string, any>)) {
      colorDatasets(instance, colors, () => undefined);
      instance.update('none');
    }
  }

  return { resolveColor, readColors, chartGlobal, adaptChartJs, fixChartContainers, refreshCharts };
}
