// `<viz-chart>` 自定义元素 —— 对应 MiniMax GenUI 的
// `src/gen-ui-sandbox/widgets/chart/element.ts`。
//
// 元素职责：
//   · 读配置（元素上的 JSON 子节点或 config 属性）→ 校验（model）→ 分派到家族；
//   · Chart.js 家族走 canvas，自绘家族直接画 SVG/HTML；
//   · 主题/语言变化时重画（minimax:set_globals 事件）；
//   · 宽度变化时：自绘家族重画，Chart.js 自己 resize；
//   · 配置出错时渲染错误条 + 抛 error 事件（宿主能看到，不白屏）。

export function chartElementModule(deps: any) {
  const { compat, colors, model: m, chartjs, extra, dom, plugins } = deps;

  const CARTESIAN = [
    'line',
    'area',
    'stackedArea',
    'bar',
    'horizontalBar',
    'stackedBar',
    'horizontalStackedBar',
    'stackedBar100',
    'horizontalStackedBar100',
    'sparkline',
  ];
  const CHARTJS_FAMILIES: Record<string, (model: any, context: any) => any> = {
    ...Object.fromEntries(CARTESIAN.map((type) => [type, chartjs.buildCartesian])),
    scatter: extra.buildScatter,
    pie: extra.buildPie,
    waterfall: extra.buildWaterfall,
    boxPlot: extra.buildBoxPlot,
  };
  const DOM_FAMILIES: Record<string, (model: any, host: HTMLElement, width?: number, height?: number) => void> = {
    leaderboard: dom.renderRanking,
    rankedList: dom.renderRanking,
    funnel: dom.renderFunnel,
    heatmap: dom.renderHeatmap,
    histogram: dom.renderHistogram,
    sankey: dom.renderSankey,
  };
  const AUTO_HEIGHT = new Set(['leaderboard', 'rankedList', 'funnel', 'heatmap']);
  const CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js';
  const WIDGET_READY_EVENT = 'minimax:widget-ready';
  const readyWidgets = new WeakSet<object>();
  const adoptedWidgetIds = new WeakSet<object>();
  let chartJsLoading: Promise<any> | null = null;
  const pluginsRegistered = new WeakSet<object>();

  function markWidgetReady(element2: object): void {
    readyWidgets.add(element2);
  }

  function markAdoptedWidgetId(element2: object): void {
    adoptedWidgetIds.add(element2);
  }

  /** 配置可以放在子 <script type="application/json"> 里，也可以直接给 config 属性。 */
  function readJsonChild(host: Element): any {
    const script = host.querySelector(':scope > script[type="application/json"]');
    if (!script?.textContent) return null;
    try {
      return JSON.parse(script.textContent);
    } catch {
      return null;
    }
  }

  function prepareChartJs(chart: any): any {
    if (!chart) return null;
    compat.adaptChartJs(() => undefined);
    if (!pluginsRegistered.has(chart)) {
      pluginsRegistered.add(chart);
      chart.register(...plugins.CHART_PLUGINS);
    }
    return chart;
  }

  /** Chart.js 是异步来的：先挂 CDN，等它到了再画。 */
  function ensureChartJs(): Promise<any> {
    const existing = (window as unknown as { Chart?: any }).Chart;
    if (existing) return Promise.resolve(prepareChartJs(existing));
    chartJsLoading ??= new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = CHART_JS_URL;
      script.onload = () => resolve(prepareChartJs((window as unknown as { Chart?: any }).Chart));
      script.onerror = () => {
        chartJsLoading = null;
        resolve(null);
      };
      document.head.append(script);
    });
    return chartJsLoading;
  }

  function locale2(): string {
    const api = (window as unknown as { minimax?: { locale?: string } }).minimax;
    return api?.locale ?? navigator.language;
  }

  function el2(className: string, text?: string): HTMLDivElement {
    const node = document.createElement('div');
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function chartHeight(model: any): number | null {
    if (AUTO_HEIGHT.has(model.spec.type)) return null;
    if (model.height !== null) return model.height;
    return model.spec.type === 'sparkline' ? chartjs.sparklineDefaultHeight() : m.DEFAULT_HEIGHT;
  }

  function reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    window.dispatchEvent(new ErrorEvent('error', { error, message: `viz-chart: ${message}` }));
  }

  const BASE_STYLES = `
.mm-widget { font-family: var(--font-sans); font-size: var(--text-sm); line-height: var(--leading-sm); color: var(--foreground); }
.mm-widget-placeholder { height: 120px; border-radius: var(--radius-card); background: var(--muted); }
.mm-widget-error { padding: var(--space-3); border-radius: var(--radius-control); background: var(--error-bg); color: var(--danger-text); }
.mm-muted { color: var(--muted-foreground); }
`;

  const STYLES = `${BASE_STYLES}
viz-chart { display: block; }
.mm-chart-compare { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--space-4); }
.mm-chart-title { font-weight: var(--font-weight-medium, 500); color: var(--foreground); }
.mm-chart-desc { color: var(--muted-foreground); font-size: var(--text-xs); margin-top: 2px; }
.mm-chart-head { margin-bottom: var(--space-3); }
.mm-chart-area { position: relative; }
.mm-chart-area canvas { display: block; }
.mm-chart-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.mm-grid { stroke: var(--chart-grid); stroke-width: 1; }
.mm-tick { fill: var(--chart-axis); font-size: 11px; font-variant-numeric: tabular-nums; }
.mm-axis-title { fill: var(--muted-foreground); font-size: 11px; }
.mm-sankey-label { fill: var(--foreground); font-size: 12px; }
.mm-sankey-link:hover, .mm-sankey-link:focus { stroke-opacity: 0.6; outline: none; }
.mm-rank { display: flex; flex-direction: column; gap: 2px; }
.mm-rank-row { position: relative; display: grid; grid-template-columns: 2em 1fr auto; gap: var(--space-2); align-items: center; padding: 5px var(--space-2); border-radius: 6px; overflow: hidden; }
.mm-rank-row[hidden] { display: none; }
.mm-rank-fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--chart-1) 14%, transparent); border-radius: 6px; }
.mm-rank-index, .mm-rank-label, .mm-rank-value { position: relative; }
.mm-rank-index { color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
.mm-rank-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-rank-value { font-variant-numeric: tabular-nums; font-weight: var(--font-weight-medium, 500); }
.mm-rank-more { margin-top: var(--space-1); }
.mm-funnel { display: flex; flex-direction: column; gap: 6px; }
.mm-funnel-row { display: grid; grid-template-columns: minmax(60px, 22%) 1fr auto; gap: var(--space-2); align-items: center; }
.mm-funnel-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted-foreground); }
.mm-funnel-track { display: flex; justify-content: center; height: 24px; border-radius: 4px; outline: none; }
.mm-funnel-bar { height: 100%; border-radius: 4px; min-width: 2px; }
.mm-funnel-value { font-variant-numeric: tabular-nums; white-space: pre; }
.mm-heat { display: grid; gap: 2px; font-size: var(--text-xs); overflow-x: auto; }
.mm-heat-head, .mm-heat-rowhead { color: var(--muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 4px; }
.mm-heat-rowhead { min-width: 48px; max-width: 140px; align-self: center; }
.mm-heat-head { text-align: center; }
.mm-heat-cell { min-height: 26px; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; color: var(--foreground); outline: none; }
.mm-heat-strong { color: #fff; }
.mm-heat-missing { background: transparent; border: 1px dashed var(--border); }
.mm-heat-hidden { border-color: transparent; }
.mm-heat-legend { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-2); font-size: var(--text-xs); color: var(--muted-foreground); }
.mm-heat-scale { width: 120px; height: 8px; border-radius: 4px; background: linear-gradient(to right, color-mix(in srgb, var(--chart-1) 12%, var(--background)), var(--chart-1)); }
`;

  class VizChart extends HTMLElement {
    // 用 declare + 构造函数赋值，**不用类字段语法**：
    // 类字段在低 target 下会被 esbuild 降级成 __publicField 辅助调用，
    // 而本类的源码要被 toString() 后原样注入 iframe（辅助是模块作用域的，注入后会 ReferenceError）。
    declare explicitConfig: any;
    declare mounted: any[];
    declare body: HTMLDivElement;
    declare observer: MutationObserver | null;
    declare resize: ResizeObserver | null;
    declare width: number;
    declare token: number;
    declare readySent: boolean;
    declare reported: boolean;
    declare lastAppearanceKey: string;
    declare onGlobals: () => void;

    constructor() {
      super();
      this.explicitConfig = undefined;
      this.mounted = [];
      this.body = document.createElement('div');
      this.observer = null;
      this.resize = null;
      this.width = 0;
      this.token = 0;
      this.readySent = false;
      this.reported = false;
      this.lastAppearanceKey = '';
      this.onGlobals = () => {
        const nextKey = this.appearanceKey();
        if (nextKey === this.lastAppearanceKey) return;
        this.lastAppearanceKey = nextKey;
        void this.render(false);
      };
    }

    appearanceKey(): string {
      const api = (window as unknown as { minimax?: { theme?: string } }).minimax;
      const theme = (typeof api?.theme === 'string' ? api.theme : undefined)
        ?? document.documentElement.getAttribute('data-theme')
        ?? '';
      return `${theme}|${locale2()}`;
    }

    get config(): any {
      return this.explicitConfig ?? readJsonChild(this);
    }

    /** 整体替换才会重画；改嵌套字段不会生效。 */
    set config(value: any) {
      this.explicitConfig = value;
      if (this.isConnected) void this.render(true);
    }

    connectedCallback(): void {
      if (!this.body.isConnected) {
        const style = document.createElement('style');
        style.textContent = STYLES;
        this.body.className = 'mm-widget';
        this.append(style, this.body);
      }
      this.lastAppearanceKey = this.appearanceKey();
      window.addEventListener('minimax:set_globals', this.onGlobals);
      this.resize = new ResizeObserver(() => this.onResize());
      this.resize.observe(this);
      if (this.config !== null && this.config !== undefined) {
        void this.render(false);
        return;
      }
      this.body.replaceChildren(el2('mm-widget-placeholder'));
      this.observer = new MutationObserver(() => {
        if (readJsonChild(this) === null) return;
        this.observer?.disconnect();
        this.observer = null;
        void this.render(false);
      });
      this.observer.observe(this, { childList: true, subtree: true, characterData: true });
    }

    disconnectedCallback(): void {
      this.token += 1;
      window.removeEventListener('minimax:set_globals', this.onGlobals);
      this.observer?.disconnect();
      this.resize?.disconnect();
      this.destroyCharts();
    }

    destroyCharts(): void {
      for (const item of this.mounted) item.chart?.destroy();
      this.mounted = [];
    }

    /** Chart.js 自己跟随宽度；HTML / SVG 画的图要按新宽度重画；从隐藏切到可见时主动 resize。 */
    onResize(): void {
      const width = this.clientWidth;
      if (width === 0) {
        this.width = 0;
        return;
      }
      const wasHidden = this.width === 0;
      if (!wasHidden && Math.abs(width - this.width) < 1) return;
      this.width = width;
      if (this.mounted.some(
        (item) => item.model.spec.type in DOM_FAMILIES && !AUTO_HEIGHT.has(item.model.spec.type),
      )) {
        void this.render(false);
        return;
      }
      if (wasHidden) {
        if (this.mounted.some((item) => item.chart && item.chart.width === 0)) {
          void this.render(false);
          return;
        }
        for (const item of this.mounted) item.chart?.resize();
      }
    }

    fail(error: unknown, host: HTMLElement): void {
      host.replaceChildren(
        el2('mm-widget-error', error instanceof Error ? error.message : String(error)),
      );
      if (this.reported) return;
      this.reported = true;
      reportError(error);
    }

    markReady(): void {
      if (this.readySent) return;
      this.readySent = true;
      markWidgetReady(this);
      this.dispatchEvent(new CustomEvent(WIDGET_READY_EVENT, { bubbles: true }));
    }

    async render(update: boolean): Promise<void> {
      const token = ++this.token;
      this.lastAppearanceKey = this.appearanceKey();
      let models: any[];
      try {
        models = m.readChartConfig(this.config);
      } catch (error) {
        this.destroyCharts();
        this.fail(error, this.body);
        this.markReady();
        return;
      }
      this.adoptId(models);
      if (update && this.tryUpdate(models)) return;
      const pending = this.layout(models);
      if (pending.length > 0) {
        const chartJs = await ensureChartJs();
        if (token !== this.token || !this.isConnected) return;
        this.width = this.clientWidth;
        for (const { item, area } of pending) this.drawChartJs(chartJs, item, area);
      }
      this.markReady();
    }

    /** 元素没有 id 时用配置里的 id（模型常写 "id": "sales" 然后按 id 取元素改配置）。 */
    adoptId(models: any[]): void {
      if (this.id || models.length !== 1) return;
      const id = models[0].id;
      if (!document.getElementById(id)) {
        this.id = id;
        markAdoptedWidgetId(this);
      }
    }

    /** 同样的图表类型：同步面板元信息与高度，只换 Chart.js 数据和选项做过渡动画。 */
    tryUpdate(models: any[]): boolean {
      if (models.length !== this.mounted.length) return false;
      const same = models.every((model, index) => {
        const item = this.mounted[index];
        return item.chart && model.spec.type === item.model.spec.type && model.spec.type in CHARTJS_FAMILIES;
      });
      if (!same) return false;
      const context = { palette: colors.readPalette(), locale: locale2() };
      try {
        models.forEach((model, index) => {
          const item = this.mounted[index];
          const next = CHARTJS_FAMILIES[model.spec.type](model, context);
          const heightChanged = this.syncPanel(item.panel, item.area, model);
          item.canvas?.setAttribute('aria-label', model.summary ?? model.title);
          item.chart.data = next.data;
          item.chart.options = { responsive: true, maintainAspectRatio: false, ...next.options };
          item.chart.update();
          if (heightChanged) item.chart.resize?.();
          item.model = model;
        });
      } catch (error) {
        this.destroyCharts();
        this.fail(error, this.body);
      }
      return true;
    }

    layout(models: any[]): any[] {
      this.destroyCharts();
      this.width = this.clientWidth;
      const container = models.length > 1 ? el2('mm-chart-compare') : this.body;
      this.body.replaceChildren();
      if (container !== this.body) this.body.append(container);
      const pending: any[] = [];
      for (const model of models) {
        const { panel, area } = this.panel(model, container);
        const item = { model, chart: null, panel, area, canvas: null };
        this.mounted.push(item);
        if (model.spec.type in CHARTJS_FAMILIES) {
          pending.push({ item, area });
          continue;
        }
        try {
          const width = area.clientWidth || this.clientWidth || 600;
          DOM_FAMILIES[model.spec.type](model, area, width, chartHeight(model) ?? m.DEFAULT_HEIGHT);
        } catch (error) {
          this.fail(error, area);
        }
      }
      return pending;
    }

    syncPanel(panel: HTMLElement, area: HTMLElement, model: any): boolean {
      const existingHead = panel.querySelector(':scope > .mm-chart-head');
      if (model.showHeader) {
        const head = existingHead ?? el2('mm-chart-head');
        const titleEl = head.querySelector(':scope > .mm-chart-title') ?? el2('mm-chart-title');
        titleEl.textContent = model.title;
        const existingDesc = head.querySelector(':scope > .mm-chart-desc');
        if (model.description) {
          const descEl = existingDesc ?? el2('mm-chart-desc');
          descEl.textContent = model.description;
          head.replaceChildren(titleEl, descEl);
        } else {
          head.replaceChildren(titleEl);
        }
        if (!existingHead) panel.prepend(head);
      } else {
        existingHead?.remove();
      }
      const existingSr = panel.querySelector(':scope > .mm-chart-sr');
      if (model.summary) {
        const sr = existingSr ?? el2('mm-chart-sr');
        sr.textContent = model.summary;
        if (!existingSr) panel.insertBefore(sr, area);
      } else {
        existingSr?.remove();
      }
      const previousHeight = area.style.height;
      const height = chartHeight(model);
      const nextHeight = height !== null ? `${height}px` : '';
      if (previousHeight !== nextHeight) {
        area.style.height = nextHeight;
        return true;
      }
      return false;
    }

    panel(model: any, container: HTMLElement): { panel: HTMLElement; area: HTMLElement } {
      const panel = el2('mm-chart-panel');
      const area = el2('mm-chart-area');
      panel.append(area);
      this.syncPanel(panel, area, model);
      container.append(panel);
      return { panel, area };
    }

    drawChartJs(ChartJs: any, item: any, area: HTMLElement): void {
      if (!ChartJs) {
        this.fail(new Error('Chart.js failed to load'), area);
        return;
      }
      try {
        const config = CHARTJS_FAMILIES[item.model.spec.type](item.model, {
          palette: colors.readPalette(),
          locale: locale2(),
        });
        config.options = { responsive: true, maintainAspectRatio: false, ...config.options };
        const canvas = document.createElement('canvas');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', item.model.summary ?? item.model.title);
        area.replaceChildren(canvas);
        item.canvas = canvas;
        item.chart = new ChartJs(canvas, config);
      } catch (error) {
        this.fail(error, area);
      }
    }
  }

  /** 在容器里挂一张图（脚本 API：minimax.mountChart）。 */
  function mountChart(container: Element, config: any): Element {
    if (!(container instanceof HTMLElement)) throw new TypeError('mountChart needs a container element');
    if (!customElements.get('viz-chart')) customElements.define('viz-chart', VizChart);
    const element2 = document.createElement('viz-chart');
    (element2 as any).config = config;
    container.replaceChildren(element2);
    return element2;
  }

  return { VizChart, mountChart, CHARTJS_FAMILIES, DOM_FAMILIES, ensureChartJs };
}
