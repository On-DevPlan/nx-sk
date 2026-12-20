// 引用字段的外部 URL 定位（任务 #124）：与 `locator.ts` 的内部定位符互补。
//
// 一条引用（reference 字段的 refs[] 项）有两种形态：
//   · 内部定位符 `nx-sk://entry|field|file/…` —— 由 locator.ts 解析；
//   · 外部 URL `http://` / `https://` / `file://` —— 由本文件解析。
//
// 为什么不放进 locator.ts：两者规则不同——locator 是短 id 文本（512 上限、段不含
// `/` 与空白），URL 可以很长（file 路径、query、fragment，上限 4096）。混在一个
// parser 里只会互相牵制；写入点在 parseLocator 失败后再问 parseRefUrl 即可。
//
// 安全红线：只认上面三种 scheme。`javascript:` / `data:` / `mailto:` 等即便语法
// 像 URL 也一律拒绝（否则面板 chip 点一下就能执行脚本）。任意脏输入返回 null，不抛。
// 本文件零依赖（浏览器与 CLI 共用）。

export type RefUrlScheme = 'http' | 'https' | 'file';

export interface RefUrl {
  kind: 'url';
  scheme: RefUrlScheme;
  href: string;
}

/** URL 引用的长度上限：比 locator 的 512 宽，仍挡住超长恶意串。 */
const MAX_URL_LEN = 4096;

const ALLOWED: readonly RefUrlScheme[] = ['http', 'https', 'file'];

/**
 * 解析一条外部 URL 引用。
 * @returns 合法返回 `{ kind:'url', scheme, href }`（href 为原文 trim 后）；其它一律 null，不抛。
 */
export function parseRefUrl(s: unknown): RefUrl | null {
  if (typeof s !== 'string') return null;
  const href = s.trim();
  if (!href || href.length > MAX_URL_LEN) return null;
  if (/[\u0000-\u001f\u007f]/.test(href)) return null;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(href);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  if (!(ALLOWED as readonly string[]).includes(scheme)) return null;
  // 基本形态校验：scheme:// 之后必须有内容（http:// 与 file:// 都不接受空 host/path）。
  if (!href.slice(m[0].length)) return null;
  return { kind: 'url', scheme: scheme as RefUrlScheme, href };
}

/** 快速判定「这个字符串是不是可引用的外部 URL」。 */
export function isRefUrl(s: unknown): boolean {
  return parseRefUrl(s) !== null;
}
