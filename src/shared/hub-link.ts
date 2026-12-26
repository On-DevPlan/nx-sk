// html-hub **文件链接模式**的共用小工具（零依赖，前后端与 CLI 共用）。
//
// 两种模式：
//   · 内联模式（默认）：HTML / CSS / JS 直接写进字段 JSON 的 styles[].slots；
//   · 文件链接模式（风格上的 link）：一个演示 = 一个 .html 文件，复杂场景 = 一个目录组
//     （html + css + js），文件放在 `~/nx-sk/html-hub/`（与附件中心 `~/nx-sk/files/` 并列），
//     字段里只存相对 `~/nx-sk/html-hub/` 的链接。
//
// 本文件只做纯字符串 / 形状校验，不碰磁盘（IO 在 core/hub-files.ts）。
// 只做类型输出：不 import shared/fields/types.ts（后者反过来引用本文件的 HubStyleLink，避免环）。

/** html-hub 风格的文件链接：相对 `~/nx-sk/html-hub/` 的 posix 路径。 */
export interface HubStyleLink {
  /** HTML 入口文件（一个演示 = 一个 .html 文件，或目录组里的入口）。 */
  html: string;
  /** 可选 CSS 文件（与 html 同根目录的相对路径）。 */
  css?: string;
  /** 可选 JS 文件。 */
  js?: string;
}

/** 文件链接根目录名（`~/nx-sk/html-hub/`，与 `files/` 并列）；路径拼装唯一走 core/paths.ts。 */
export const HUB_LINK_DIR_NAME = 'html-hub';
export const HUB_LINK_SLOTS = ['html', 'css', 'js'] as const;
/** 给人看的位置提示（只用于文案，不参与路径拼接）。 */
export const HUB_LINK_ROOT_HINT = '~/nx-sk/html-hub/';

/** 规范化相对链接路径：反斜杠转正斜杠、去 `./`；拒绝绝对路径 / `..` / 空段 / 控制字符。 */
export function normalizeHubRelPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().replace(/\\/g, '/');
  if (!s || s.length > 240) return null;
  while (s.startsWith('./')) s = s.slice(2);
  if (!s || s.startsWith('/') || /^[a-zA-Z]:/.test(s) || s.includes('://')) return null;
  const segs = s.split('/');
  if (segs.some((seg) => !seg || seg === '.' || seg === '..' || /[\u0000-\u001f\u007f]/.test(seg))) return null;
  return segs.join('/');
}

/** 任意输入 → HubStyleLink；不合法返回 undefined（读侧不抛，脏值只当没有链接）。 */
export function normalizeHubLink(raw: unknown): HubStyleLink | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const html = normalizeHubRelPath(o.html);
  if (!html || !/\.html?$/i.test(html)) return undefined;
  const link: HubStyleLink = { html };
  const css = normalizeHubRelPath(o.css);
  if (css && css !== html) link.css = css;
  const js = normalizeHubRelPath(o.js);
  if (js && js !== html) link.js = js;
  return link;
}

export function isHubLink(v: unknown): v is HubStyleLink {
  return !!normalizeHubLink(v);
}

export function sameHubLink(a: unknown, b: unknown): boolean {
  const x = normalizeHubLink(a);
  const y = normalizeHubLink(b);
  if (!x || !y) return false;
  return x.html === y.html && (x.css || '') === (y.css || '') && (x.js || '') === (y.js || '');
}

/** 链接模式的人读一行：`文件链接 → login-btn.html（css: login-btn.css）`。 */
export function formatHubLink(link: HubStyleLink): string {
  const extra = [
    link.css ? `css: ${link.css}` : '',
    link.js ? `js: ${link.js}` : '',
  ].filter(Boolean).join('，');
  return `文件链接 → ${link.html}${extra ? `（${extra}）` : ''}`;
}

/** 浏览器预览用的原样流 URL：按相对路径逐段编码，保留 `/`（相对资源才能跟着解析）。 */
export function hubFileUrl(rel: string): string {
  return `/api/html-hub/files/${String(rel).split('/').map(encodeURIComponent).join('/')}`;
}
