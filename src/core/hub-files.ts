// html-hub 文件链接模式的磁盘操作：根目录 `~/nx-sk/html-hub/`（与附件中心 `~/nx-sk/files/` 并列）。
//
// 两种用法：
//   · 简单：一个 demo 就是一个 .html 文件（`<demo>.html`），css/js 可内联在 html 里，
//     也可以是同名旁挂 `style.css` / `script.js` 或 html 里 `<link>` / `<script src>` 指向的文件；
//   · 复杂：一个 demo 是一个本地文件组（目录，含 index.html 与 css/js 等），整目录导入后链接。
//
// 字段值里只存相对 `~/nx-sk/html-hub/` 的链接（HubStyleLink）；本文件负责
// 导入（复制进根目录或直接引用根目录内已有文件）、按链接读写源码、以及浏览器预览的原样流。
import { createReadStream, existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { basename, dirname, extname, join, parse, relative, resolve, sep } from 'node:path';
import { badInput, notFound } from './errors.ts';
import { copyTree, ensureDir, removeTree } from './fsx.ts';
import { displayPath, htmlHubDir, isInside, toPosix } from './paths.ts';
import { HUB_LINK_SLOTS, hubFileUrl, normalizeHubRelPath, normalizeHubLink } from '../shared/hub-link.ts';
import type { HubStyleLink } from '../shared/hub-link.ts';

/** 单个文本文件上限（防失控大文件把字段/预览拖垮）。 */
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

/** 预览流的 MIME 表（覆盖 html / css / js 与常见静态资源）。 */
const HUB_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

export function hubFilesRoot(): string {
  return htmlHubDir();
}

/** 相对链接 → 绝对路径；逃出根目录（绝对路径 / `..` / 空）一律拒绝。 */
export function hubLinkAbs(rel: unknown): string {
  const norm = normalizeHubRelPath(rel);
  if (!norm) throw badInput(`非法文件链接路径：${JSON.stringify(rel ?? '')}（应为相对 ~/nx-sk/html-hub/ 的路径，不含 .. 或盘符）`);
  const root = hubFilesRoot();
  const abs = resolve(root, norm.split('/').join(sep));
  if (!isInside(root, abs) || abs === resolve(root)) throw badInput(`文件链接路径越界：${norm}`);
  return abs;
}

async function readTextMaybe(abs: string): Promise<string | null> {
  try {
    const st = await fsp.stat(abs);
    if (!st.isFile()) return null;
    if (st.size > MAX_TEXT_BYTES) throw badInput(`文件过大（上限 5MB）：${displayPath(abs)}`);
    return await fsp.readFile(abs, 'utf8');
  } catch (e) {
    if ((e as { code?: string })?.code === 'ENOENT' || (e as { code?: string })?.code === 'ENOTDIR') return null;
    throw e;
  }
}

export interface HubLinkSlots {
  slots: Record<string, string>;
  missing: string[];
}

/** 按字段里的链接读磁盘：html 必读；css / js 有链接才读。缺文件记进 missing（不抛）。 */
export async function readHubLinkSlots(link: HubStyleLink): Promise<HubLinkSlots> {
  const slots: Record<string, string> = {};
  const missing: string[] = [];
  for (const slot of HUB_LINK_SLOTS) {
    const rel = link[slot];
    if (!rel) { slots[slot] = ''; continue; }
    let abs: string;
    try { abs = hubLinkAbs(rel); } catch { slots[slot] = ''; missing.push(rel); continue; }
    const text = await readTextMaybe(abs);
    if (text === null) { slots[slot] = ''; missing.push(rel); } else slots[slot] = text;
  }
  return { slots, missing };
}

/** 给没有独立文件的槽位推导旁挂文件路径：index.html → style.css / script.js；其余按同名。 */
export function deriveSidecarRel(htmlRel: string, slot: 'css' | 'js'): string {
  const p = parse(htmlRel);
  const dir = p.dir ? `${p.dir}/` : '';
  if (p.name.toLowerCase() === 'index') return `${dir}${slot === 'css' ? 'style.css' : 'script.js'}`;
  return `${dir}${p.name}.${slot}`;
}

export interface HubLinkWriteResult {
  link: HubStyleLink;
  written: string[];
}

/** 写回链接文件：slots 里给了字符串的槽位写盘；缺 css/js 文件路径时按 html 推导后补进链接。 */
export async function writeHubLinkSlots(link: HubStyleLink, slots: Record<string, string>): Promise<HubLinkWriteResult> {
  const next: HubStyleLink = { ...link };
  const written: string[] = [];
  for (const slot of HUB_LINK_SLOTS) {
    const text = slots[slot];
    if (typeof text !== 'string') continue;
    if (!next[slot]) {
      if (!text.trim()) continue;
      if (slot === 'html') throw badInput('文件链接缺少 html 路径');
      next[slot] = deriveSidecarRel(next.html, slot);
    }
    const rel = next[slot]!;
    const abs = hubLinkAbs(rel);
    await ensureDir(dirname(abs));
    await fsp.writeFile(abs, text, 'utf8');
    written.push(rel);
  }
  return { link: normalizeHubLink(next) || next, written };
}

/** 解析 import 来源；支持绝对路径、相对 cwd 的路径，以及已在 ~/nx-sk/html-hub/ 内的相对链接。 */
export interface HubFileSource {
  abs: string;
  root: string;
  type: 'file' | 'dir';
  insideRoot: boolean;
  rel: string | null;
}

export async function inspectHubFileSource(source: unknown): Promise<HubFileSource> {
  const raw = String(source ?? '').trim();
  if (!raw) throw badInput('缺少 --file <本地 html 文件或目录>');
  const root = hubFilesRoot();
  const primary = resolve(process.cwd(), raw);
  let abs: string | null = existsSync(primary) ? primary : null;
  if (!abs) {
    const rel = normalizeHubRelPath(raw);
    if (rel) {
      const inRoot = resolve(root, rel.split('/').join(sep));
      if (isInside(root, inRoot) && existsSync(inRoot)) abs = inRoot;
    }
  }
  if (!abs) throw badInput(`找不到本地文件或目录：${raw}`);
  const st = await fsp.stat(abs);
  const type: 'file' | 'dir' = st.isDirectory() ? 'dir' : 'file';
  if (type === 'file' && !/\.html?$/i.test(extname(abs))) {
    throw badInput(`文件链接只接受 .html / .htm 文件（或包含 index.html 的目录），收到：${basename(abs)}`);
  }
  const insideRoot = isInside(root, abs) && resolve(abs) !== resolve(root);
  const rel = insideRoot ? toPosix(relative(root, abs)) : null;
  return { abs, root, type, insideRoot, rel };
}

function demoSlug(name: unknown): string {
  const s = String(name ?? '').trim()
    .replace(/\s+/g, '-')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 60);
  return s || 'demo';
}

function uniqueDirRel(root: string, base: string): string {
  let n = 1;
  let rel = base;
  while (existsSync(join(root, rel.split('/').join(sep)))) {
    n += 1;
    rel = `${base}-${n}`;
  }
  return rel;
}

function cleanLocalRef(raw: string): string | null {
  const v = raw.trim().replace(/\\/g, '/').split(/[?#]/)[0];
  if (!v || v.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(v)) return null;
  const norm = normalizeHubRelPath(v);
  return norm;
}

/** 从 HTML 正文里找第一个本地 css / js 引用（相对 html 所在目录）。 */
function assetRefsFromHtml(html: string): { css?: string; js?: string } {
  const out: { css?: string; js?: string } = {};
  for (const m of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const ref = cleanLocalRef(m[1]);
    if (ref && /\.css$/i.test(ref)) { out.css = ref; break; }
  }
  for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const ref = cleanLocalRef(m[1]);
    if (ref && /\.m?js$/i.test(ref)) { out.js = ref; break; }
  }
  return out;
}

async function fileExists(abs: string): Promise<boolean> {
  try { return (await fsp.stat(abs)).isFile(); } catch { return false; }
}

function joinRel(a: string, b: string): string {
  const left = a.replace(/\/+$/, '');
  return left ? `${left}/${b}` : b;
}

/** 目录组里找入口 html：index.html / index.htm 优先，否则唯一的顶层 .html。 */
async function pickEntryHtml(dirAbs: string): Promise<string> {
  const names = (await fsp.readdir(dirAbs, { withFileTypes: true })).filter((d) => d.isFile()).map((d) => d.name);
  for (const preferred of ['index.html', 'index.htm']) {
    if (names.includes(preferred)) return preferred;
  }
  const htmls = names.filter((n) => /\.html?$/i.test(n));
  if (htmls.length === 1) return htmls[0];
  if (!htmls.length) throw badInput('目录里没有 .html 文件：需要一个 index.html（或唯一的 .html）作为演示入口');
  throw badInput(`目录顶层有多个 .html（${htmls.join('、')}）：请放一个 index.html 作为入口`);
}

async function detectDirAssets(dirAbs: string, entryName: string): Promise<{ css?: string; js?: string }> {
  const htmlAbs = join(dirAbs, entryName.split('/').join(sep));
  const html = (await readTextMaybe(htmlAbs)) || '';
  const refs = assetRefsFromHtml(html);
  const out: { css?: string; js?: string } = {};
  for (const slot of ['css', 'js'] as const) {
    const fromHtml = refs[slot];
    if (fromHtml && await fileExists(join(dirAbs, fromHtml.split('/').join(sep)))) {
      // 只认同目录树内可解析的引用（从 html 所在目录算起，避免 ../ 逃逸）。
      const hitRel = normalizeHubRelPath(fromHtml);
      if (hitRel) { out[slot] = hitRel; continue; }
    }
    const stem = parse(entryName).name;
    const candidates = slot === 'css'
      ? ['style.css', `${stem}.css`]
      : ['script.js', `${stem}.js`];
    for (const c of candidates) {
      if (await fileExists(join(dirAbs, c))) { out[slot] = c; break; }
    }
    if (!out[slot]) {
      const top = (await fsp.readdir(dirAbs, { withFileTypes: true }))
        .filter((d) => d.isFile() && extname(d.name).toLowerCase() === (slot === 'css' ? '.css' : '.js'))
        .map((d) => d.name);
      if (top.length === 1) out[slot] = top[0];
    }
  }
  return out;
}

/** 单文件来源的旁挂 css/js：返回相对 html 所在目录的 posix 路径（保留原始相对结构）。 */
async function detectFileAssets(fileAbs: string): Promise<{ css?: string; js?: string }> {
  const dirAbs = dirname(fileAbs);
  const stem = parse(fileAbs).name;
  const html = (await readTextMaybe(fileAbs)) || '';
  const refs = assetRefsFromHtml(html);
  const out: { css?: string; js?: string } = {};
  for (const slot of ['css', 'js'] as const) {
    const fromHtml = refs[slot];
    if (fromHtml) {
      const abs = resolve(dirAbs, fromHtml.split('/').join(sep));
      if (isInside(dirAbs, abs) && await fileExists(abs)) { out[slot] = fromHtml; continue; }
    }
    const fallback = `${stem}.${slot}`;
    if (await fileExists(join(dirAbs, fallback))) out[slot] = fallback;
  }
  return out;
}

function safeBaseName(fileAbs: string): string {
  return basename(fileAbs).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'index.html';
}

export interface HubFileImportResult {
  link: HubStyleLink;
  copied: boolean;
  files: string[];
  root: string;
  displayRoot: string;
  source: string;
}

/** 导入（或引用根目录内已有的）本地文件组，返回字段里要存的相对链接。 */
export async function importHubFileGroup(input: { source: unknown; demoName: string }): Promise<HubFileImportResult> {
  const src = await inspectHubFileSource(input.source);
  const root = src.root;
  const displayRoot = displayPath(root);
  const files: string[] = [];
  const add = (rel: string | undefined) => { if (rel && !files.includes(rel)) files.push(rel); };

  if (src.type === 'file') {
    const assets = await detectFileAssets(src.abs);
    const htmlDirRel = src.insideRoot && src.rel ? toPosix(relative(root, dirname(src.abs))) : null;
    if (src.insideRoot && src.rel) {
      // 已经在 ~/nx-sk/html-hub/ 里：直接链接，不复制。
      const link: HubStyleLink = { html: src.rel };
      add(link.html);
      for (const slot of ['css', 'js'] as const) {
        const rel = assets[slot];
        if (!rel) continue;
        const full = normalizeHubRelPath(joinRel(htmlDirRel || '', rel));
        if (full) { link[slot] = full; add(full); }
      }
      return { link, copied: false, files, root, displayRoot, source: src.abs };
    }
    // 外部单文件：为这个 demo 建一个同名目录（保留 html 相对引用的 css/js 结构），一起拷进去。
    await ensureDir(root);
    const slug = demoSlug(input.demoName || parse(src.abs).name);
    const dirRel = uniqueDirRel(root, slug);
    const destDir = join(root, dirRel.split('/').join(sep));
    const htmlName = safeBaseName(src.abs);
    const link: HubStyleLink = { html: joinRel(dirRel, htmlName) };
    await ensureDir(destDir);
    try {
      await fsp.copyFile(src.abs, join(destDir, htmlName));
      add(link.html);
      for (const slot of ['css', 'js'] as const) {
        const rel = assets[slot];
        if (!rel) continue;
        const safeRel = normalizeHubRelPath(rel);
        if (!safeRel) continue;
        const srcAsset = resolve(dirname(src.abs), safeRel.split('/').join(sep));
        if (!isInside(dirname(src.abs), srcAsset) || !(await fileExists(srcAsset))) continue;
        const dstRel = joinRel(dirRel, safeRel);
        const dstAbs = join(root, dstRel.split('/').join(sep));
        await ensureDir(dirname(dstAbs));
        await fsp.copyFile(srcAsset, dstAbs);
        link[slot] = dstRel;
        add(dstRel);
      }
    } catch (e) {
      await removeTree(destDir).catch(() => {});
      throw e;
    }
    return { link, copied: true, files, root, displayRoot, source: src.abs };
  }

  // 目录组：入口 html + css/js 一起链接；外部目录整目录拷进根目录，根目录内已有的直接引用。
  const entrySrc = await pickEntryHtml(src.abs);
  const assetsSrc = await detectDirAssets(src.abs, entrySrc);
  const dirPrefix = src.insideRoot && src.rel ? src.rel : null;
  let dirRel = dirPrefix;
  if (!dirRel) {
    await ensureDir(root);
    const slug = demoSlug(input.demoName || basename(src.abs));
    dirRel = uniqueDirRel(root, slug);
    const destAbs = join(root, dirRel.split('/').join(sep));
    try {
      await copyTree(src.abs, destAbs);
    } catch (e) {
      await removeTree(destAbs).catch(() => {});
      throw e;
    }
  }
  const link: HubStyleLink = { html: joinRel(dirRel, entrySrc) };
  add(link.html);
  if (assetsSrc.css) { link.css = joinRel(dirRel, assetsSrc.css); add(link.css); }
  if (assetsSrc.js) { link.js = joinRel(dirRel, assetsSrc.js); add(link.js); }
  return { link, copied: !dirPrefix, files, root, displayRoot, source: src.abs };
}

/** CLI `html-hub file` 的只读信息（不吐二进制，给路径与预览链接）。 */
export async function hubFileInfo(pathArg: unknown) {
  const rel = normalizeHubRelPath(pathArg);
  if (!rel) throw badInput(`非法文件路径：${JSON.stringify(pathArg ?? '')}`);
  const abs = hubLinkAbs(rel);
  const st = await fsp.stat(abs).catch(() => null);
  if (!st || !st.isFile()) throw notFound(`文件链接不存在：${rel}（根目录 ${displayPath(hubFilesRoot())}）`);
  return { status: 'ok' as const, path: rel, displayPath: displayPath(abs), url: hubFileUrl(rel), bytes: st.size };
}

/** HTTP 原样流（预览 iframe 的 src）：只服务 `~/nx-sk/html-hub/` 内的文件，且拒绝符号链接逃逸。 */
export async function serveHubFile(pathArg: unknown, res: ServerResponse): Promise<void> {
  const rel = normalizeHubRelPath(pathArg);
  if (!rel) throw badInput(`非法文件路径：${JSON.stringify(pathArg ?? '')}`);
  const abs = hubLinkAbs(rel);
  const rootReal = await fsp.realpath(hubFilesRoot()).catch(() => resolve(hubFilesRoot()));
  const absReal = await fsp.realpath(abs).catch(() => null);
  if (!absReal || !isInside(rootReal, absReal)) throw notFound(`文件链接不存在：${rel}`);
  const st = await fsp.stat(absReal);
  if (!st.isFile()) throw notFound(`文件链接不存在：${rel}`);
  const ext = extname(absReal).toLowerCase();
  await new Promise<void>((resolveDone, reject) => {
    const rs = createReadStream(absReal);
    rs.once('error', reject);
    rs.once('open', () => {
      res.writeHead(200, {
        'content-type': HUB_MIME[ext] || 'application/octet-stream',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      rs.pipe(res);
      rs.once('end', resolveDone);
      rs.once('error', reject);
    });
  });
}

export function renderHubFile(d: Awaited<ReturnType<typeof hubFileInfo>>) {
  return `文件链接文件：${d.path}（${d.bytes} B）\n路径：${d.displayPath}\n预览：${d.url}`;
}
