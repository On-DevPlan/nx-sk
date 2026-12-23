// visualize（可视化卡片）的值规格：前后端共用的纯函数，零依赖。
//
// 值 = 一段自描述 JSON（VisualizeDoc）。其中 `html` 是「卡片片段」——
// MiniMax visualize 那种写法：<style>（可选）+ 标记 + <script>（可选）；
// 标记里可含 <iframe src="https://…"> 内嵌一个 https 网页。
//
// 本文件只做形状归一与字符串拼装，**不解析 HTML、不执行任何代码**：
// 片段真正跑起来是在面板的 opaque-origin 沙箱 iframe 里（web/.../visualize/）。
import type { VisualizeDoc } from '../types.ts';

export const VISUALIZE_SCHEMA = 'nx-sk/visualize@1';

/** 卡片片段的字符上限：超了就是模型跑偏，截断比整份吞掉好。 */
const MAX_HTML = 400_000;
/** 标题 / 摘要的字符上限。 */
const MAX_TEXT = 2_000;

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function emptyDoc(): VisualizeDoc {
  return { v: 1, schema: VISUALIZE_SCHEMA, title: '', summary: '', html: '', updatedAt: '' };
}

/** 任意输入 → VisualizeDoc；空/坏输入给空文档（读侧不能因为一条坏卡片把条目打挂）。 */
export function parseVisualize(raw: unknown): VisualizeDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return emptyDoc();
    try { value = JSON.parse(text); } catch { return emptyDoc(); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyDoc();
  const o = value as Record<string, unknown>;
  const doc: VisualizeDoc = {
    v: 1,
    schema: VISUALIZE_SCHEMA,
    title: clip(o.title, MAX_TEXT).trim(),
    summary: clip(o.summary, MAX_TEXT).trim(),
    // 片段有自己的上限（卡片比标题大两个数量级），别跟标题共用 str() 的截断。
    html: clip(o.html, MAX_HTML),
    updatedAt: clip(o.updatedAt, MAX_TEXT).trim(),
  };
  if (o.state !== undefined && o.state !== null) doc.state = o.state;
  return doc;
}

/** 是否有可展示内容：空卡片不落盘（coerce 返回 null）。 */
export function visualizeHasContent(doc: VisualizeDoc): boolean {
  return !!doc.html.trim() || !!doc.title?.trim() || !!doc.summary?.trim();
}

/** 模板 / 列表摘要：一行讲清这是什么。 */
export function visualizeSummary(doc: VisualizeDoc): string {
  const title = doc.title?.trim() || '未命名可视化卡片';
  return `${title} · 卡片 ${doc.html.length} 字符`;
}

/** CLI / 模板的人读行。 */
export function formatVisualize(doc: VisualizeDoc): string[] {
  const lines = [visualizeSummary(doc)];
  if (doc.summary?.trim()) lines.push(doc.summary.trim());
  if (doc.html.trim()) lines.push(`片段 ${doc.html.length} 字符${visualizeHasScript(doc.html) ? '（含脚本）' : ''}`);
  return lines;
}

/** 片段里有没有可执行脚本：面板据此提示「这张卡会跑代码」。 */
export function visualizeHasScript(html: string): boolean {
  return /<script\b/i.test(html);
}

/**
 * 沙箱文档的内容安全策略。
 *
 * 与 MiniMax GenUI 导出的 CSP 同口径，只多开一条「嵌 https 网页」的口子：
 * 默认全禁，只放行内联脚本/样式、几张 CDN（图表库）、data:/blob: 图片，
 * 以及 **https: 的嵌套 iframe（frame-src / child-src）**——
 * connect-src 仍 'none'（卡片自己的 fetch/XHR/WebSocket 全断），
 * http:、data:、blob:、srcdoc 与本机地址的 iframe 一律不放，
 * frame-ancestors 不设（沙箱由外层 iframe 的 sandbox="allow-scripts" 管）。
 * 嵌进来的页面继承外层沙箱的 opaque origin（拿不到 cookie/storage，
 * 也读不到卡片与宿主）；对方站自己发 X-Frame-Options / CSP frame-ancestors
 * 拒绝被嵌时仍会空白——那是对方站的策略，宿主不绕过。
 */
export const VISUALIZE_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://esm.sh https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://esm.sh https://unpkg.com https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com https://fonts.bunny.net",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-src https:",
  "child-src https:",
  "worker-src 'none'",
  "object-src 'none'",
  "media-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** 卡片片段在沙箱里的落点 id（宿主与卡片侧约定）。 */
export const VISUALIZE_CARD_PAYLOAD_ID = 'nx-sk-visualize-card';
/** 卡片在沙箱里的根容器 id（尺寸上报与快照都按它算）。 */
export const VISUALIZE_ROOT_ID = 'minimax-gen-ui-root';

/** 把片段塞进 JSON script 标签：闭合标签必须转义，否则提前结束 script。 */
function escapePayload(html: string): string {
  return html.replace(/<\/(script)/gi, '<\\/$1');
}

export interface VisualizeSandboxOptions {
  /** 卡片片段（模型写的 HTML）。 */
  html: string;
  /** 沙箱运行时代码（宿主注入的内联脚本）。 */
  runtime: string;
  /** 图表子系统源码（<viz-chart> 组件本体）；先于运行时注入。 */
  chartSource?: string;
  /** Chart.js 本体（UMD 源码文本）；卡片用到图表时由宿主内联，离线也能画。 */
  chartJsSource?: string;
  /** 卡片样式预设（宿主的 CSS 文本）。 */
  presetCss?: string;
  /** 文档标题。 */
  title?: string;
}

/**
 * 拼出沙箱文档（srcdoc）。
 *
 * 卡片片段走 `<script type="application/json">` 载荷：不会被执行，
 * 也不会因为片段里出现 `</script>` 而截断文档。
 */
export function visualizeSandboxDocument(opts: VisualizeSandboxOptions): string {
  const payload = JSON.stringify({ html: opts.html });
  return [
    '<!doctype html>',
    '<html lang="zh" data-theme="light">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="' + VISUALIZE_CSP + '">',
    '<meta name="referrer" content="no-referrer">',
    '<title>' + escapeHtml(opts.title || '可视化卡片') + '</title>',
    '<style>' + (opts.presetCss || '') + '</style>',
    '</head>',
    '<body>',
    '<div id="' + VISUALIZE_ROOT_ID + '"></div>',
    '<script type="application/json" id="' + VISUALIZE_CARD_PAYLOAD_ID + '">' + escapePayload(payload) + '<\/script>',
    opts.chartJsSource ? '<script>' + opts.chartJsSource + '<\/script>' : '',
    opts.chartSource ? '<script>' + opts.chartSource + '<\/script>' : '',
    '<script>' + opts.runtime + '<\/script>',
    '</body>',
    '</html>',
  ].join('\n');
}

/** 导出成独立 HTML 时的转义（标题会进 <title>）。 */
export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
