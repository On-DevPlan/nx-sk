// 卡片沙箱的**宿主侧**：建 iframe、递 MessagePort、应答 JSON-RPC、注入设计令牌。
//
// 与 MiniMax GenUI 同一套机制：
//   宿主 ──postMessage(port)──▶ 沙箱 iframe（opaque origin，sandbox="allow-scripts"）
//   双方 ──JSON-RPC 2.0 over MessagePort──▶ 彼此
//
// 为什么要 iframe 而不是就地渲染：卡片是模型写的代码。就地渲染等于把宿主页面
// 的 DOM / cookie / storage 交给它；opaque origin 的 iframe 拿不到这些，
// 加上 CSP 断掉网络，卡片只能操作自己。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { visualizeSandboxDocument } from '../../../../../shared/fields/visualize/index.ts';
import { VISUALIZE_RUNTIME_SOURCE } from './runtime.ts';
import { VISUALIZE_CHART_SOURCE } from './chart/install.ts';
import presetCss from './preset.css?raw';

const GUEST_PORT_MESSAGE = 'minimax:gen-ui-guest-port';
const PROTOCOL_VERSION = '2026-01-26';

/** 卡片就绪状态（宿主据此显示状态条）。 */
export interface VisualizeReady {
  status: 'ok' | 'error' | 'blank';
  firstError?: { name: string; message: string; phase: string };
  compatFixes?: string[];
  cspBlocked?: number;
  hasExportableSvg?: boolean;
}

/** 卡片快照（导出成独立 HTML 用）。 */
export interface VisualizeSnapshot {
  html: string;
  styles: string;
  width: number;
  height: number;
}

export interface VisualizeSandboxOptions {
  /** 卡片片段。 */
  html: string;
  title?: string;
  /** 卡片状态（minimax.setWidgetState 的持久化载体）。 */
  state?: unknown;
  onHeight?: (height: number) => void;
  onReady?: (ready: VisualizeReady) => void;
  /** 卡片请求把一句话交回宿主（minimax.sendFollowUpMessage）。 */
  onMessage?: (prompt: string) => void;
  /** 卡片改了状态，宿主据此回写字段值。 */
  onState?: (next: unknown) => void;
}

function readVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** 把 --mid 变成半透明色（--subtle-foreground 要比正文淡一档）。 */
function fade(color: string, alpha: number): string {
  const hex = color.trim();
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 宿主页面的调色板 → 卡片契约里的变量名。
 *
 * 卡片统一认 MiniMax 那套名字（--foreground / --card / --accent …），
 * 宿主负责翻译：这样模型写的卡片在 MiniMax 与 nx-sk 两边都成立，
 * 换宿主配色也不用改卡片。
 */
export function cardTokens(): Record<string, string> {
  const ink = readVar('--ink', '#14161a');
  const mid = readVar('--mid', '#635f59');
  const paper = readVar('--paper', '#ffffff');
  const soft = readVar('--soft', '#f9f8f7');
  const soft2 = readVar('--soft-2', '#eeeceb');
  const line = readVar('--line', 'rgba(55, 53, 47, .09)');
  const lineStrong = readVar('--line-strong', 'rgba(55, 53, 47, .16)');
  const accent = readVar('--accent', '#4b6b8a');
  const danger = readVar('--danger', '#b3261e');
  return {
    '--foreground': ink,
    '--muted-foreground': mid,
    '--subtle-foreground': fade(mid, 0.62),
    '--card': paper,
    '--muted': soft,
    '--background': soft,
    '--border': line,
    '--border-light': fade(line, 0.6),
    '--border-strong': lineStrong,
    '--accent': accent,
    '--primary': ink,
    '--primary-foreground': '#ffffff',
    '--secondary': soft2,
    '--success': '#1f7a4d',
    '--success-bg': 'rgba(31, 127, 77, .1)',
    '--warning': '#99690f',
    '--warning-bg': 'rgba(153, 105, 15, .1)',
    '--destructive': danger,
    '--error-bg': 'rgba(179, 38, 30, .1)',
    '--tag-bg': soft2,
    '--chart-1': '#4b515a',
    '--chart-2': '#1f5f8b',
    '--chart-3': '#2f6f5e',
    '--chart-4': '#8a6d3b',
    '--chart-5': '#8c6b6b',
    '--chart-6': '#4b6b8a',
    '--chart-grid': line,
    '--chart-axis': mid,
    '--font-sans': readVar('--font-sans', 'system-ui, -apple-system, "Segoe UI", sans-serif'),
    '--font-mono': readVar('--font-mono', 'ui-monospace, Consolas, Menlo, monospace'),
    '--text-xs': '12px',
    '--text-sm': '13px',
    '--text-base': '14px',
    '--text-lg': '16px',
    '--radius-control': readVar('--radius-btn', '8px'),
    '--radius-card': readVar('--radius-box', '10px'),
  };
}

interface PendingHost {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

/**
 * 建一张卡片沙箱。
 *
 * 返回值里 frameRef 挂到 <iframe>，其余是宿主要用的动作。
 */
export function useVisualizeSandbox(opts: VisualizeSandboxOptions) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const portRef = useRef<MessagePort | null>(null);
  const pendingRef = useRef<Map<number, PendingHost>>(new Map());
  const nextIdRef = useRef(1);
  const stateRef = useRef<unknown>(opts.state);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  stateRef.current = opts.state;

  const [height, setHeight] = useState(0);
  const [ready, setReady] = useState<VisualizeReady | null>(null);
  // Chart.js 本体：卡片用到图表时才**动态加载并内联**进沙箱（不进首屏包，也不需要外网）。
  const [chartJsSource, setChartJsSource] = useState<string | null>(null);
  const [needsChartJs, setNeedsChartJs] = useState(false);

  useEffect(() => {
    let alive = true;
    const needs = /<viz-chart\b/i.test(opts.html) || /new\s+Chart\s*\(/.test(opts.html);
    setNeedsChartJs(needs);
    if (!needs) {
      setChartJsSource(null);
      return undefined;
    }
    void import('../../../../../../node_modules/chart.js/dist/chart.umd.js?raw')
      .then((mod) => { if (alive) setChartJsSource(mod.default); })
      .catch(() => { if (alive) setChartJsSource(null); });
    return () => { alive = false; };
  }, [opts.html]);

  const srcDoc = useMemo(
    () => visualizeSandboxDocument({
      html: opts.html,
      runtime: VISUALIZE_RUNTIME_SOURCE,
      chartSource: VISUALIZE_CHART_SOURCE,
      chartJsSource: chartJsSource ?? undefined,
      presetCss,
      title: opts.title,
    }),
    [opts.html, opts.title, chartJsSource],
  );

  const send = useCallback((message: Record<string, unknown>) => {
    portRef.current?.postMessage(message);
  }, []);

  const request = useCallback((method: string, params?: unknown): Promise<unknown> => {
    const id = nextIdRef.current++;
    return new Promise((resolve, reject) => {
      pendingRef.current.set(id, { resolve, reject });
      send(params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params });
    });
  }, [send]);

  const handleGuestMessage = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as Record<string, unknown>;
    if (typeof msg.method === 'string' && 'id' in msg) {
      const id = msg.id as number;
      const params = (msg.params ?? {}) as Record<string, unknown>;
      if (msg.method === 'ui/initialize') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            hostCapabilities: {
              message: true,
              openLinks: true,
              experimental: { 'minimax/gen-ui': { features: [] } },
            },
            hostContext: {
              theme: 'light',
              locale: typeof navigator !== 'undefined' ? navigator.language : 'zh',
              displayMode: 'inline',
              styles: { variables: cardTokens() },
              // 上次存下的卡片状态：卡片打开时据此还原（滑块位置、选中的项）。
              'minimax/widgetState': stateRef.current ?? null,
            },
          },
        });
        return;
      }
      if (msg.method === 'ui/open-link') {
        const url = String(params.url ?? '');
        try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* 宿主不拦外链 */ }
        send({ jsonrpc: '2.0', id, result: { opened: true } });
        return;
      }
      if (msg.method === 'minimax/gen-ui/copy-text') {
        const text = String(params.text ?? '');
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        send({ jsonrpc: '2.0', id, result: { copied: true } });
        return;
      }
      if (msg.method === 'ui/message') {
        const content = Array.isArray(params.content) ? params.content : [];
        const first = content[0] as { text?: string } | undefined;
        if (first?.text) optsRef.current.onMessage?.(first.text);
        send({ jsonrpc: '2.0', id, result: { sent: true } });
        return;
      }
      if (msg.method === 'minimax/gen-ui/state') {
        const next = (msg.params ?? null) as unknown;
        stateRef.current = next;
        optsRef.current.onState?.(next);
        send({ jsonrpc: '2.0', id, result: { snapshot: { state: next, revision: Date.now() } } });
        return;
      }
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported method ${msg.method}` } });
      return;
    }
    if (typeof msg.method === 'string') {
      const params = (msg.params ?? {}) as Record<string, unknown>;
      if (msg.method === 'ui/notifications/size-changed') {
        const h = Number(params.height ?? 0);
        if (Number.isFinite(h) && h > 0) {
          setHeight(h);
          optsRef.current.onHeight?.(h);
        }
        return;
      }
      if (msg.method === 'minimax/gen-ui/ready') {
        const next = params as unknown as VisualizeReady;
        setReady(next);
        optsRef.current.onReady?.(next);
      }
    }
  }, [send]);

  const connect = useCallback(() => {
    const frame = frameRef.current;
    if (!frame?.contentWindow) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = (ev: MessageEvent) => handleGuestMessage(ev.data);
    channel.port1.start();
    portRef.current = channel.port1;
    frame.contentWindow.postMessage({ type: GUEST_PORT_MESSAGE, initId: 'nx-sk-visualize' }, '*', [channel.port2]);
  }, [handleGuestMessage]);

  useEffect(() => {
    setHeight(0);
    setReady(null);
  }, [srcDoc]);

  useEffect(() => () => {
    portRef.current?.close();
    portRef.current = null;
  }, []);

  const captureSnapshot = useCallback(async (): Promise<VisualizeSnapshot | null> => {
    try {
      const result = await request('minimax/gen-ui/capture-snapshot');
      return (result ?? null) as VisualizeSnapshot | null;
    } catch {
      return null;
    }
  }, [request]);

  const exportSvg = useCallback(async (): Promise<string | null> => {
    try {
      const result = await request('minimax/gen-ui/export-svg') as { svg?: string | null } | null;
      return result?.svg ?? null;
    } catch {
      return null;
    }
  }, [request]);

  return {
    frameRef,
    srcDoc,
    height,
    ready,
    connect,
    captureSnapshot,
    exportSvg,
    /** 卡片要画图表、但图表库还在加载：先别挂 iframe，免得卡片里先闪一次「Chart.js failed to load」。 */
    chartJsPending: needsChartJs && !chartJsSource,
  };
}
