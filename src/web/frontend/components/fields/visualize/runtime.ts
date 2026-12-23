// 卡片侧运行时（跑在沙箱 iframe 里）。
//
// 为什么要写成函数再 toString：这段代码要**原样**进 iframe —— 宿主不打包它、
// 不给它做压缩，也就没有模块作用域。所以写成普通模块就没法当字符串注入；
// 用「自包含函数 + toString」既保留 TS 类型检查，又拿到可注入的源码。
//
// 纪律：**这个函数必须自包含**——不许引用模块作用域的任何东西
// （toString 出来的源码会丢掉闭包），依赖全部写在函数体里。
//
// 协议与 MiniMax GenUI 同名同形：JSON-RPC 2.0 over MessagePort，
// 方法名沿用 ui/initialize、ui/notifications/size-changed、minimax/gen-ui/ready 等。

/** 卡片沙箱运行时的源码（注入 iframe 的内联脚本）。 */
export function visualizeGuestRuntime(): void {
  const ROOT_ID = 'minimax-gen-ui-root';
  const PAYLOAD_ID = 'nx-sk-visualize-card';
  const PROTOCOL_VERSION = '2026-01-26';
  const CHART_JS_SRC = 'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js';
  const METHODS = {
    initialize: 'ui/initialize',
    initialized: 'ui/notifications/initialized',
    hostContextChanged: 'ui/notifications/host-context-changed',
    sizeChanged: 'ui/notifications/size-changed',
    message: 'ui/message',
    openLink: 'ui/open-link',
    state: 'minimax/gen-ui/state',
    ready: 'minimax/gen-ui/ready',
    copyText: 'minimax/gen-ui/copy-text',
    captureSnapshot: 'minimax/gen-ui/capture-snapshot',
    exportSvg: 'minimax/gen-ui/export-svg',
  };
  const ERRORS = { methodNotFound: -32601, invalidParams: -32602, internal: -32603, rejected: -32000 };

  const state = {
    port: null as MessagePort | null,
    nextId: 1,
    pending: new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>(),
    queue: [] as Record<string, unknown>[],
    context: null as Record<string, unknown> | null,
    widgetState: null as unknown,
    canMessage: false,
    canOpenLinks: false,
    rendered: false,
    readySent: false,
    lastHeight: -1,
    sizeFrame: 0,
    firstError: null as { name: string; message: string; phase: string } | null,
    cspBlocked: 0,
    compatFixes: new Set<string>(),
    failedResources: new Set<string>(),
  };

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function isId(value: unknown): boolean {
    return (typeof value === 'number' && Number.isSafeInteger(value)) || typeof value === 'string';
  }

  function parseJsonRpcMessage(value: unknown): Record<string, unknown> | null {
    if (!isRecord(value) || value.jsonrpc !== '2.0') return null;
    if (typeof value.method === 'string') {
      if (value.method.length === 0 || value.method.length > 128) return null;
      if ('id' in value) return isId(value.id) ? value : null;
      return value;
    }
    if (!isId(value.id)) return null;
    if ('error' in value) {
      const err = value.error;
      if (!isRecord(err) || typeof err.code !== 'number' || typeof err.message !== 'string') return null;
    }
    return value;
  }

  // ── 传输 ────────────────────────────────────────────────────────────────
  function send(message: Record<string, unknown>): void {
    if (!state.port) {
      state.queue.push(message);
      return;
    }
    state.port.postMessage(message);
  }

  function request(method: string, params?: unknown): Promise<unknown> {
    const id = state.nextId++;
    return new Promise((resolve, reject) => {
      state.pending.set(id, { resolve, reject });
      send(params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params });
    });
  }

  function notify(method: string, params?: unknown): void {
    send(params === undefined ? { jsonrpc: '2.0', method } : { jsonrpc: '2.0', method, params });
  }

  function respondResult(id: unknown, result: unknown): void {
    send({ jsonrpc: '2.0', id, result });
  }

  function respondError(id: unknown, code: number, message: string): void {
    send({ jsonrpc: '2.0', id, error: { code, message } });
  }

  // ── 宿主上下文（主题 / 语言 / 设计令牌） ─────────────────────────────────
  function applyContext(patch: Record<string, unknown>): void {
    const next = { ...(state.context || {}), ...patch };
    state.context = next;
    const root = document.documentElement;
    const theme = typeof next.theme === 'string' ? next.theme : 'light';
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    root.lang = typeof next.locale === 'string' ? next.locale : 'zh';
    const styles = isRecord(next.styles) ? next.styles : null;
    const variables = styles && isRecord(styles.variables) ? styles.variables : {};
    for (const [name, value] of Object.entries(variables)) {
      if (/^--[a-z0-9-]+$/i.test(name) && typeof value === 'string' && value.length < 256) {
        root.style.setProperty(name, value);
      }
    }
    if ('minimax/widgetState' in next) state.widgetState = next['minimax/widgetState'] ?? null;
    publishGlobals();
  }

  function publishGlobals(): void {
    if (!state.context) return;
    const globals = {
      theme: state.context.theme,
      displayMode: state.context.displayMode,
      locale: state.context.locale,
      widgetState: state.widgetState,
    };
    window.dispatchEvent(new CustomEvent('minimax:set_globals', { detail: { globals } }));
  }

  // ── 颜色探针（图表取色用） ───────────────────────────────────────────────
  function resolveColor(variable: string, fallback: string): string {
    const probe = document.createElement('span');
    probe.hidden = true;
    document.documentElement.appendChild(probe);
    probe.style.color = `var(${variable}, ${fallback})`;
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value || fallback;
  }

  function readColors(): Record<string, unknown> {
    return {
      chart: [1, 2, 3, 4, 5, 6].map((i) => resolveColor(`--chart-${i}`, '#4f86f7')),
      grid: resolveColor('--chart-grid', '#e5e6e8'),
      axis: resolveColor('--chart-axis', '#8a8d93'),
      foreground: resolveColor('--foreground', '#1d1e20'),
      muted: resolveColor('--muted-foreground', '#6b6e73'),
      background: resolveColor('--background', '#ffffff'),
    };
  }

  // ── 挂载卡片片段 ────────────────────────────────────────────────────────
  function cardHtml(): string {
    const el = document.getElementById(PAYLOAD_ID);
    if (!el) return '';
    try {
      const payload = JSON.parse(el.textContent || '{}');
      return typeof payload.html === 'string' ? payload.html : '';
    } catch {
      return '';
    }
  }

  const EXECUTABLE_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'module']);

  function isExecutableScript(el: Element): boolean {
    const type = (el.getAttribute('type') || '').trim().toLowerCase();
    return EXECUTABLE_TYPES.has(type);
  }

  /**
   * 片段进 DOM：DOM API 插入的 <script> 不会执行，必须逐个换成新的元素。
   * （这是 MiniMax GenUI 运行时 mountCard 的同一手法。）
   */
  function mountCard(container: HTMLElement, html: string): void {
    const template = document.createElement('template');
    template.innerHTML = html;
    container.replaceChildren(template.content);
    const mounted = Array.from(container.querySelectorAll('script')).filter(isExecutableScript);
    for (const old of mounted) {
      const fresh = document.createElement('script');
      for (const attr of Array.from(old.attributes)) fresh.setAttribute(attr.name, attr.value);
      fresh.textContent = old.textContent;
      old.replaceWith(fresh);
    }
  }

  /** 卡片里写了 new Chart( 时，自动挂 Chart.js（与 MiniMax 同一套 CDN 口径）。 */
  function ensureChartJs(container: HTMLElement): void {
    const usesChart = /new\s+Chart\s*\(/.test(Array.from(container.querySelectorAll('script')).map((s) => s.textContent || '').join('\n'));
    if (!usesChart) return;
    if (document.querySelector(`script[src="${CHART_JS_SRC}"]`)) return;
    const script = document.createElement('script');
    script.src = CHART_JS_SRC;
    script.async = false;
    document.head.appendChild(script);
  }

  /** 等 Chart.js 就绪（库是异步来的，图表要等它到位再画）。 */
  function whenChartReady(done: () => void): void {
    const ctor = (window as unknown as { Chart?: unknown }).Chart;
    if (ctor) { done(); return; }
    const existing = document.querySelector(`script[src="${CHART_JS_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => done(), { once: true });
      existing.addEventListener('error', () => done(), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = CHART_JS_SRC;
    script.async = false;
    script.addEventListener('load', () => done(), { once: true });
    script.addEventListener('error', () => done(), { once: true });
    document.head.appendChild(script);
  }

  // ── 尺寸上报 ────────────────────────────────────────────────────────────
  function measureContentHeight(): number {
    const body = document.body;
    let maxBottom = 0;
    if (body) {
      for (const child of Array.from(body.children)) {
        if (!(child instanceof HTMLElement) || child.hidden) continue;
        const style = getComputedStyle(child);
        if (style.display === 'none' || style.position === 'fixed' || style.position === 'absolute') continue;
        const rect = child.getBoundingClientRect();
        const bottom = rect.bottom + window.scrollY;
        if (rect.height > 0 && bottom > maxBottom) maxBottom = bottom;
      }
    }
    if (maxBottom > 0) maxBottom += Number.parseFloat(getComputedStyle(body).paddingBottom) || 0;
    const base = maxBottom > 0 ? maxBottom : document.documentElement.getBoundingClientRect().height;
    return Math.ceil(Math.max(base, 1));
  }

  function scheduleSize(): void {
    if (state.sizeFrame) return;
    state.sizeFrame = requestAnimationFrame(() => {
      state.sizeFrame = 0;
      const height = measureContentHeight();
      if (height === state.lastHeight) return;
      state.lastHeight = height;
      notify(METHODS.sizeChanged, { height });
    });
  }

  // ── 就绪报告 ────────────────────────────────────────────────────────────
  function isBlank(container: HTMLElement): boolean {
    const rect = container.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return true;
    if ((container.innerText ?? '').trim().length > 0) return false;
    return !container.querySelector('svg, canvas, img, video, [class], input, button');
  }

  function hasExportableSvg(container: HTMLElement): boolean {
    return Array.from(container.querySelectorAll('svg')).some(
      (svg) => !svg.parentElement?.closest('svg') && svg.getBoundingClientRect().width >= 32,
    );
  }

  function reportReady(status: string): void {
    if (state.readySent) return;
    state.readySent = true;
    const container = document.getElementById(ROOT_ID);
    const resolved = status === 'ok'
      ? (state.firstError ? 'error' : container && isBlank(container) ? 'blank' : 'ok')
      : status;
    notify(METHODS.ready, {
      status: resolved,
      firstError: state.firstError ?? undefined,
      compatFixes: Array.from(state.compatFixes),
      cspBlocked: state.cspBlocked,
      hasExportableSvg: container ? hasExportableSvg(container) : false,
    });
  }

  // ── 快照 / 导出 ─────────────────────────────────────────────────────────
  function captureDomSnapshot(): { html: string; styles: string; width: number; height: number } {
    const container = document.getElementById(ROOT_ID);
    if (!container) return { html: '', styles: '', width: 320, height: 48 };
    const bounds = container.getBoundingClientRect();
    const docEl = document.documentElement;
    const contentWidth = Math.max(container.scrollWidth, bounds.width);
    const contentHeight = Math.max(container.scrollHeight, bounds.height);
    const width = Math.max(1, Math.min(Math.ceil(contentWidth > 0 ? contentWidth : docEl.scrollWidth), 4096));
    const height = Math.max(1, Math.min(Math.ceil(contentHeight > 0 ? contentHeight : docEl.scrollHeight), 16384));
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('script, meta[http-equiv="refresh" i], base').forEach((node) => node.remove());
    const headStyles = Array.from(document.querySelectorAll('style'))
      .filter((node) => !container.contains(node))
      .map((node) => node.textContent ?? '')
      .filter(Boolean)
      .join('\n');
    const rootInlineVars: string[] = [];
    for (let i = 0; i < docEl.style.length; i++) {
      const name = docEl.style.item(i);
      if (!/^--[a-z0-9-]+$/i.test(name)) continue;
      const value = docEl.style.getPropertyValue(name).trim();
      if (value && !/[;{}<]/u.test(value)) rootInlineVars.push(`${name}:${value}`);
    }
    const rootVarsCss = rootInlineVars.length > 0 ? `:root{${rootInlineVars.join(';')}}` : '';
    return { html: clone.innerHTML, styles: [rootVarsCss, headStyles].filter(Boolean).join('\n'), width, height };
  }

  const SVG_EXPORT_STYLE_PROPS = [
    'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
    'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'opacity', 'visibility',
    'display', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric',
    'text-anchor', 'dominant-baseline', 'letter-spacing',
  ];

  function captureExportableSvg(): string | null {
    const container = document.getElementById(ROOT_ID);
    if (!container) return null;
    const svgs = Array.from(container.querySelectorAll('svg')).filter(
      (node) => !node.parentElement?.closest('svg') && node.getBoundingClientRect().width >= 32,
    );
    if (svgs.length === 0) return null;
    const target = svgs.sort(
      (a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height,
    )[0];
    const clone = target.cloneNode(true) as SVGElement;
    const rect = target.getBoundingClientRect();
    const vb = target.viewBox?.baseVal;
    const exportWidth = Math.round(rect.width > 0 ? rect.width : vb && vb.width > 0 ? vb.width : 0);
    const exportHeight = Math.round(rect.height > 0 ? rect.height : vb && vb.height > 0 ? vb.height : 0);
    if (exportWidth > 0 && exportHeight > 0 && !clone.getAttribute('width')) clone.setAttribute('width', String(exportWidth));
    if (exportWidth > 0 && exportHeight > 0 && !clone.getAttribute('height')) clone.setAttribute('height', String(exportHeight));
    if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${exportWidth} ${exportHeight}`);
    // 计算样式内联：导出的 SVG 脱离页面后要自己认得 fill / stroke / 字号。
    const nodes = [clone, ...Array.from(clone.querySelectorAll('*'))] as unknown as SVGElement[];
    for (const el of nodes) {
      const cs = getComputedStyle(el);
      for (const prop of SVG_EXPORT_STYLE_PROPS) {
        const value = cs.getPropertyValue(prop).trim();
        if (value) el.style.setProperty(prop, value);
      }
    }
    clone.querySelectorAll('script, foreignObject').forEach((node) => node.remove());
    const computed = getComputedStyle(document.documentElement);
    const vars = Array.from(computed)
      .filter((name) => name.startsWith('--'))
      .map((name) => `${name}:${computed.getPropertyValue(name)}`)
      .join(';');
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('style', `${clone.getAttribute('style') ?? ''};${vars};font-family:${computed.getPropertyValue('--font-sans')}`);
    return new XMLSerializer().serializeToString(clone);
  }

  // ── viz-chart（图表组件） ───────────────────────────────────────────────
  function defineVizChart(): void {
    if (customElements.get('viz-chart')) return;
    class VizChart extends HTMLElement {
      private cfg: Record<string, unknown> | null = null;
      private canvas: HTMLCanvasElement | null = null;

      connectedCallback(): void {
        const attr = this.getAttribute('data-config');
        if (attr) {
          try { this.cfg = JSON.parse(attr); } catch { this.cfg = null; }
        }
        const type = this.getAttribute('type');
        if (type && this.cfg) this.cfg = { ...this.cfg, type };
        this.render();
      }

      set config(value: Record<string, unknown> | null) {
        this.cfg = value;
        this.render();
      }

      get config(): Record<string, unknown> | null {
        return this.cfg;
      }

      private render(): void {
        const cfg = this.cfg;
        if (!cfg) return;
        if (!this.canvas) {
          this.canvas = document.createElement('canvas');
          this.replaceChildren(this.canvas);
        }
        whenChartReady(() => {
          const ChartCtor = (window as unknown as { Chart?: new (el: HTMLCanvasElement, c: unknown) => unknown }).Chart;
          if (!ChartCtor || !this.canvas) return;
          const data = (cfg.data as Record<string, unknown>) || cfg;
          new ChartCtor(this.canvas, {
            type: (cfg.type as string) || 'bar',
            data,
            options: (cfg.options as Record<string, unknown>) || {},
          });
        });
      }
    }
    customElements.define('viz-chart', VizChart);
  }

  // ── 对外 API（window.minimax） ──────────────────────────────────────────
  function defineApi(): void {
    const api = {
      get theme(): string { return (state.context?.theme as string) || 'light'; },
      get displayMode(): string { return (state.context?.displayMode as string) || 'inline'; },
      get locale(): string { return (state.context?.locale as string) || navigator.language; },
      get widgetState(): unknown { return state.widgetState; },
      get colors(): Record<string, unknown> { return readColors(); },
      async setWidgetState(next: unknown): Promise<unknown> {
        try {
          const result = await request(METHODS.state, next);
          if (isRecord(result) && isRecord(result.snapshot)) state.widgetState = result.snapshot.state ?? null;
          return result ?? { persisted: false };
        } catch {
          return { persisted: false };
        }
      },
      async sendFollowUpMessage(input: { prompt?: string; title?: string }): Promise<void> {
        const prompt = input?.prompt;
        if (typeof prompt !== 'string' || prompt.trim().length === 0) throw new TypeError('prompt must be a non-empty string');
        await request(METHODS.message, { role: 'user', content: [{ type: 'text', text: prompt }], userActivated: true, title: input?.title });
      },
      async openExternal(input: { href?: string }): Promise<void> {
        const href = input?.href;
        if (typeof href !== 'string') return;
        await request(METHODS.openLink, { url: href });
      },
      async copyText(text: string): Promise<void> {
        if (typeof text !== 'string') return;
        await request(METHODS.copyText, { text });
      },
      mountChart(container: Element, config: Record<string, unknown>): Element {
        const el = document.createElement('viz-chart');
        container.replaceChildren(el);
        (el as unknown as { config: Record<string, unknown> }).config = config;
        return el;
      },
    };
    Object.defineProperty(window, 'minimax', { configurable: false, writable: false, value: Object.freeze(api) });
  }

  // ── 宿主来�� ────────────────────────────────────────────────────────────
  function handleHostRequest(id: unknown, method: string): void {
    if (method === METHODS.captureSnapshot) {
      try { respondResult(id, captureDomSnapshot()); } catch { respondError(id, ERRORS.internal, 'Failed to capture card snapshot'); }
      return;
    }
    if (method === METHODS.exportSvg) {
      try { respondResult(id, { svg: captureExportableSvg() }); } catch { respondError(id, ERRORS.internal, 'Failed to export SVG'); }
      return;
    }
    respondError(id, ERRORS.methodNotFound, `Unsupported method ${method}`);
  }

  function handleNotification(method: string, params: unknown): void {
    if (method === METHODS.hostContextChanged && isRecord(params)) applyContext(params);
  }

  function receive(raw: unknown): void {
    const message = parseJsonRpcMessage(raw);
    if (!message) return;
    if ('method' in message && 'id' in message) {
      handleHostRequest(message.id, message.method as string);
      return;
    }
    if ('method' in message) {
      handleNotification(message.method as string, message.params);
      return;
    }
    const id = message.id as number;
    const pending = state.pending.get(id);
    if (!pending) return;
    state.pending.delete(id);
    if (message.error) pending.reject(message.error);
    else pending.resolve(message.result);
  }

  function acceptPort(event: MessageEvent): void {
    if (window.parent === window || event.source !== window.parent) return;
    const data = event.data as { type?: string; initId?: string } | null;
    const port = event.ports && event.ports[0];
    if (!data || data.type !== 'minimax:gen-ui-guest-port' || !port) return;
    if (state.port) return;
    state.port = port;
    port.onmessage = (ev: MessageEvent) => receive(ev.data);
    port.start();
    for (const queued of state.queue.splice(0)) port.postMessage(queued);
    void handshake();
  }

  async function handshake(): Promise<void> {
    const result = await request(METHODS.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      appInfo: { name: 'nx-sk-visualize', version: '1' },
      appCapabilities: {},
    });
    if (isRecord(result)) {
      const hostCapabilities = isRecord(result.hostCapabilities) ? result.hostCapabilities : {};
      const extension = isRecord(hostCapabilities.experimental) ? hostCapabilities.experimental : {};
      const genUi = isRecord(extension['minimax/gen-ui']) ? extension['minimax/gen-ui'] : {};
      const features = Array.isArray(genUi.features) ? (genUi.features as string[]) : [];
      state.canMessage = Boolean(hostCapabilities.message);
      state.canOpenLinks = Boolean(hostCapabilities.openLinks);
      state.compatFixes = new Set(features);
      applyContext(isRecord(result.hostContext) ? result.hostContext : {});
    }
    notify(METHODS.initialized);
  }

  // ── 启动 ────────────────────────────────────────────────────────────────
  /** 等宿主把 MessagePort 递过来（宿主在 iframe load 后递）。 */
  function waitForPort(timeoutMs = 2000): Promise<boolean> {
    if (state.port) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (state.port) return resolve(true);
        if (Date.now() - started > timeoutMs) return resolve(false);
        window.setTimeout(tick, 30);
      };
      tick();
    });
  }

  async function boot(): Promise<void> {
    defineVizChart();
    defineApi();
    // 先握手再挂载：宿主能力（能否追问 / 能否开链接）与设计令牌都随握手到达。
    const connected = await waitForPort();
    if (connected) {
      try { await handshake(); } catch { /* 宿主不在线：按独立模式继续渲染 */ }
    }
    const container = document.getElementById(ROOT_ID);
    if (!container) {
      reportReady('error');
      return;
    }
    const html = cardHtml();
    if (!html.trim()) {
      reportReady('blank');
      scheduleSize();
      return;
    }
    try {
      mountCard(container, html);
      ensureChartJs(container);
      state.rendered = true;
    } catch (err) {
      state.firstError = { name: 'Error', message: String(err).slice(0, 300), phase: 'render' };
      reportReady('error');
      return;
    }
    new ResizeObserver(scheduleSize).observe(container);
    scheduleSize();
    reportReady('ok');
  }

  window.addEventListener('message', acceptPort);
  window.addEventListener('error', (event) => {
    if (event.target && event.target !== window) {
      const el = event.target as Element;
      const url = ['src', 'href', 'data']
        .map((name) => (el as unknown as Record<string, unknown>)[name] || el.getAttribute(name))
        .find((value) => typeof value === 'string' && value.length > 0);
      if (typeof url === 'string') state.failedResources.add(url.slice(0, 200));
      return;
    }
    if (state.firstError) return;
    state.firstError = {
      name: event.error?.name || 'Error',
      message: String(event.message || '').slice(0, 300),
      phase: 'script',
    };
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (state.firstError) return;
    state.firstError = { name: 'UnhandledRejection', message: String(event.reason).slice(0, 300), phase: 'script' };
  });
  document.addEventListener('securitypolicyviolation', () => { state.cspBlocked += 1; });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

/** 注入 iframe 的运行时代码（把函数体变成自执行脚本）。 */
export const VISUALIZE_RUNTIME_SOURCE = `(${visualizeGuestRuntime.toString()})();`;
