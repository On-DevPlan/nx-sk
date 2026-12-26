// html-hub **文件链接模式**的业务操作（CLI `html-hub add --file / link / unlink` 与
// put / history restore / get / list 的链接分支）。内联模式仍走 core/hub-service.ts 的纯算子。
//
// 约定：字段值里只存相对 `~/nx-sk/html-hub/` 的链接（style.link）；读（get）按链接
// 从磁盘加载源码；写（put / history restore）写回文件，JSON 里该风格的 slots 保持空。
import { badInput, notFound } from './errors.ts';
import { displayPath } from './paths.ts';
import { locateHub, writeHubDoc, type HubLocated } from './hub-store.ts';
import { storeDb } from './store.ts';
import { hydrateHtmlHubDoc, hydrateHtmlHubStyle, demoLongMeta } from './hub-long.ts';
import {
  hubFilesRoot, importHubFileGroup, inspectHubFileSource, readHubLinkSlots, writeHubLinkSlots,
} from './hub-files.ts';
import { demoBrief, hubBase, slotSizes, styleBrief } from './hub-brief.ts';
import {
  HUB_SLOTS, hubAddDemo, hubFindDemo, hubPutSlots, hubRestoreHistory, hubStyleOf, hubSummary,
  type HubKind,
} from '../shared/hub.ts';
import { hubLinkStyle, hubUnlinkStyle } from '../shared/hub-link-ops.ts';
import type { HubDemo, HubStyle } from '../shared/fields/types.ts';

type Ctx = Record<string, unknown>;

function cloneDoc<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function emptySlots(kind: HubKind): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slot of HUB_SLOTS[kind]) out[slot] = '';
  return out;
}

/** 把 loc 的文档 hydrate 成完整内容（html-hub；svg-hub 原样返回）。 */
export function hydrateLocAll(kind: HubKind, loc: HubLocated): HubLocated {
  if (kind !== 'html-hub') return loc;
  return { ...loc, doc: hydrateHtmlHubDoc(loc.doc, storeDb()) };
}

/** 只 hydrate 指定演示（按这张入口卡片的 data 链接取整张内容；其它演示保持 long-data 链接）。 */
export function hydrateLocStyle(kind: HubKind, loc: HubLocated, demo?: unknown, style?: unknown): HubLocated {
  if (kind !== 'html-hub') return loc;
  return { ...loc, doc: hydrateHtmlHubStyle(loc.doc, demo, style, storeDb()) };
}

/** 读某套风格的实际源码：文件链接模式按链接读盘，内联模式直接给 slots。 */
export async function resolveStyleSlots(style: HubStyle): Promise<{ slots: Record<string, string>; missing: string[] }> {
  if (!style.link) return { slots: style.slots, missing: [] };
  return readHubLinkSlots(style.link);
}

/** 列表 / 整份 get 的演示简报：文件链接模式的风格顺带读盘算大小（缺文件记 missing）。 */
export async function enrichDemoBrief(kind: HubKind, demo: HubDemo) {
  const brief = demoBrief(kind, demo);
  if (!brief) return null;
  // v17：紧凑字段值里一张入口卡片的整张内容存在一条 long-data（demo.data）；
  // 列表简报只读它的 ext 元信息（各风格 sizes / historyCount），不读 value。
  const longStyles = new Map<string, { sizes?: Record<string, number>; historyCount?: number }>();
  if (kind === 'html-hub' && demo.data) {
    try {
      const meta = demoLongMeta(demo, storeDb());
      const list = Array.isArray(meta?.ext?.styles) ? meta.ext.styles as Array<Record<string, unknown>> : [];
      for (const item of list) {
        const sizes = item.sizes && typeof item.sizes === 'object' && !Array.isArray(item.sizes)
          ? item.sizes as Record<string, number> : undefined;
        const hc = Number(item.historyCount);
        longStyles.set(String(item.name ?? ''), {
          sizes, historyCount: Number.isFinite(hc) ? hc : undefined,
        });
      }
    } catch { /* 元信息读不到不影响简报 */ }
  }
  for (let i = 0; i < demo.styles.length; i += 1) {
    const s = demo.styles[i];
    if (s.link) {
      try {
        const r = await readHubLinkSlots(s.link);
        brief.styles[i] = styleBrief(kind, s, demo.activeStyle, r.slots, r.missing);
      } catch { /* 读盘失败不影响简报，保留空 sizes */ }
      continue;
    }
    const meta = longStyles.get(s.name);
    if (meta) {
      brief.styles[i] = {
        ...brief.styles[i],
        historyCount: meta.historyCount ?? brief.styles[i].historyCount,
        sizes: meta.sizes && Object.keys(meta.sizes).length ? meta.sizes : brief.styles[i].sizes,
      };
    }
  }
  return brief;
}

/** `html-hub add --demo ... --file <本地 html 或目录>`：导入文件组并建成文件链接演示。 */
export async function addLinkedDemo(kind: HubKind, loc: HubLocated, ctx: Ctx) {
  if (kind !== 'html-hub') throw badInput(`只有 html-hub 支持 --file 文件链接模式（${kind} 只能用内联槽位）`);
  const demoName = String(ctx.demo ?? '').trim();
  if (!demoName) throw badInput('缺少 --demo <演示名>（用法: nx-sk html-hub add --demo 登录按钮 --file ./login.html）');
  const codeUsed = HUB_SLOTS[kind].filter((s) => ctx[`code-${s}`] !== undefined && ctx[`code-${s}`] !== null);
  if (codeUsed.length) throw badInput('--file 与 --code-* 互斥：文件链接模式从本地文件组加载源码，不再内联 slots');
  if (ctx['dry-run']) {
    const src = await inspectHubFileSource(ctx.file);
    return {
      status: 'skipped' as const, dryRun: true, ...hubBase(loc),
      wouldAdd: { name: demoName, style: String(ctx.style ?? '').trim() || 'default', file: displayPath(src.abs), fileType: src.type },
    };
  }
  const existing = hubFindDemo(loc.doc, demoName);
  if (existing) {
    return { status: 'skipped' as const, reason: '演示已存在', ...hubBase(loc), demo: demoBrief(kind, existing) };
  }
  const imported = await importHubFileGroup({ source: ctx.file, demoName });
  const res = hubAddDemo(loc.doc, {
    name: demoName, label: ctx.label, desc: ctx.desc, tags: ctx.tags,
    style: ctx.style, descStyle: ctx['style-desc'], slots: {}, link: imported.link,
  }, kind);
  if (res.status === 'blocked') throw badInput(res.reason || '新建失败');
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '演示已存在', ...hubBase(loc), demo: demoBrief(kind, res.demo), link: imported.link };
  }
  await writeHubDoc(loc, res.doc);
  return {
    status: 'ok' as const, ...hubBase(loc), summary: hubSummary(res.doc),
    demo: demoBrief(kind, hubFindDemo(res.doc, res.demo!.name)),
    link: imported.link, fileRoot: imported.displayRoot, files: imported.files, copied: imported.copied,
  };
}

/** put 的文件链接分支：目标风格是 link 模式时把改动写回本地文件；不是则返回 null 走内联路径。 */
export async function tryPutLinked(kind: HubKind, loc: HubLocated, input: {
  demo: string; style?: string; slots: Record<string, string>; dryRun?: boolean;
}) {
  if (kind !== 'html-hub') return null;
  const docDemo = hubFindDemo(loc.doc, input.demo);
  if (!docDemo) return null;
  const styleName = String(input.style ?? '').trim() || docDemo.activeStyle || '';
  const style = styleName ? hubStyleOf(docDemo, styleName) : undefined;
  if (!style?.link) return null;
  const cur = await readHubLinkSlots(style.link);
  if (cur.missing.includes(style.link.html)) {
    throw notFound(`文件链接的 HTML 文件不存在：${style.link.html}（根目录 ${displayPath(hubFilesRoot())}）`);
  }
  const virtual = cloneDoc(loc.doc);
  const vStyle = hubStyleOf(hubFindDemo(virtual, docDemo.name)!, style.name)!;
  vStyle.slots = { ...cur.slots };
  const res = hubPutSlots(virtual, { demo: docDemo.name, style: style.name, slots: input.slots }, kind);
  if (res.status === 'blocked') throw badInput(res.reason || '保存失败');
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '内容无变化', ...hubBase(loc), demo: docDemo.name, style: style.name };
  }
  if (input.dryRun) {
    return {
      status: 'skipped' as const, dryRun: true, ...hubBase(loc), demo: docDemo.name, style: style.name,
      wouldChange: res.changed, historyCount: res.historyCount,
    };
  }
  const wr = await writeHubLinkSlots(style.link, res.style!.slots);
  const outDoc = res.doc;
  const outStyle = hubStyleOf(hubFindDemo(outDoc, docDemo.name)!, style.name)!;
  outStyle.link = wr.link;
  outStyle.slots = emptySlots(kind);
  await writeHubDoc(loc, outDoc);
  return {
    status: 'ok' as const, ...hubBase(loc), demo: docDemo.name, style: style.name,
    changed: res.changed, historyCount: res.historyCount, summary: hubSummary(outDoc),
    link: wr.link, fileRoot: displayPath(hubFilesRoot()), filesWritten: wr.written,
  };
}

/** history restore 的文件链接分支：恢复快照时同时写回本地文件；不是 link 模式则返回 null。 */
export async function tryRestoreLinked(kind: HubKind, loc: HubLocated, input: {
  demo: string; style: string; snapshot: unknown; dryRun?: boolean;
}) {
  if (kind !== 'html-hub') return null;
  const docDemo = hubFindDemo(loc.doc, input.demo);
  if (!docDemo) return null;
  const style = hubStyleOf(docDemo, input.style || docDemo.activeStyle || '');
  if (!style?.link) return null;
  const id = String(input.snapshot ?? '').trim();
  const hit = (style.history || []).find((h) => h.id === id);
  if (!hit) throw notFound(`历史快照不存在：${id || '（未指定 --snapshot）'}`);
  if (input.dryRun) {
    return { status: 'skipped' as const, dryRun: true, ...hubBase(loc), demo: docDemo.name, style: style.name, wouldRestore: id };
  }
  const cur = await readHubLinkSlots(style.link);
  const virtual = cloneDoc(loc.doc);
  const vStyle = hubStyleOf(hubFindDemo(virtual, docDemo.name)!, style.name)!;
  vStyle.slots = { ...cur.slots };
  const res = hubRestoreHistory(virtual, { demo: docDemo.name, style: style.name, snapshot: id }, kind);
  if (res.status === 'blocked') throw badInput(res.reason || '恢复失败');
  const restored = res.style!.slots;
  const wr = await writeHubLinkSlots(style.link, { html: restored.html, css: restored.css, js: restored.js });
  const outDoc = res.doc;
  const outStyle = hubStyleOf(hubFindDemo(outDoc, docDemo.name)!, style.name)!;
  outStyle.link = wr.link;
  outStyle.slots = emptySlots(kind);
  await writeHubDoc(loc, outDoc);
  return {
    status: 'ok' as const, ...hubBase(loc), demo: docDemo.name, style: style.name,
    restored: id, historyCount: res.historyCount, link: wr.link, filesWritten: wr.written,
  };
}

/** `html-hub link`：把已有演示/风格链接到本地文件组（导入到 ~/nx-sk/html-hub/）。 */
export async function linkStyle(kind: HubKind, ctx: Ctx) {
  if (kind !== 'html-hub') throw badInput('只有 html-hub 支持文件链接模式');
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demoName = String(ctx.demo ?? '').trim();
  if (!demoName) throw badInput('缺少 --demo <演示名>（用法: nx-sk html-hub link --demo 登录按钮 --file ./login.html）');
  const demo = hubFindDemo(loc.doc, demoName);
  if (!demo) throw notFound(`演示不存在：${demoName}——现有：${loc.doc.demos.map((d) => d.name).join('、') || '（还没有演示）'}`);
  const styleName = String(ctx.style ?? '').trim() || demo.activeStyle || 'default';
  if (ctx['dry-run']) {
    const src = await inspectHubFileSource(ctx.file);
    return { status: 'skipped' as const, dryRun: true, ...hubBase(loc), demo: demo.name, style: styleName, wouldLink: displayPath(src.abs) };
  }
  const locH = hydrateLocStyle(kind, loc, demo.name, styleName);
  const imported = await importHubFileGroup({ source: ctx.file, demoName: demo.name });
  const res = hubLinkStyle(locH.doc, { demo: demo.name, style: styleName, link: imported.link }, kind);
  if (res.status === 'blocked') throw badInput(res.reason || '文件链接失败');
  if (res.status === 'skipped') {
    return { status: 'skipped' as const, reason: res.reason || '文件链接无变化', ...hubBase(loc), demo: res.demo!.name, style: res.style!.name, link: res.style!.link };
  }
  await writeHubDoc(locH, res.doc);
  return {
    status: 'ok' as const, ...hubBase(loc), demo: res.demo!.name, style: res.style!.name,
    link: res.style!.link, fileRoot: imported.displayRoot, files: imported.files, copied: imported.copied,
    summary: hubSummary(res.doc),
  };
}

/** `html-hub unlink`：把文件链接模式的风格转回内联（当前文件内容写进 JSON slots）。 */
export async function unlinkStyle(kind: HubKind, ctx: Ctx) {
  if (kind !== 'html-hub') throw badInput('只有 html-hub 支持文件链接模式');
  const loc = await locateHub(kind, ctx.entry, ctx.field);
  const demoName = String(ctx.demo ?? '').trim();
  if (!demoName) throw badInput('缺少 --demo <演示名>');
  const demo = hubFindDemo(loc.doc, demoName);
  if (!demo) throw notFound(`演示不存在：${demoName}`);
  const rawStyle = String(ctx.style ?? '').trim();
  const style = hubStyleOf(demo, rawStyle || demo.activeStyle || '');
  if (!style) throw notFound(`风格不存在：${rawStyle || '（未指定）'}——演示「${demo.name}」现有：${demo.styles.map((s) => s.name).join('、') || '无'}`);
  if (!style.link) throw badInput('这套风格不是文件链接模式（无需 unlink）');
  const cur = await readHubLinkSlots(style.link);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, ...hubBase(loc), demo: demo.name, style: style.name, wouldSlots: slotSizes(kind, cur.slots), link: style.link };
  }
  const locH = hydrateLocStyle(kind, loc, demo.name, style.name);
  const res = hubUnlinkStyle(locH.doc, { demo: demo.name, style: style.name, slots: cur.slots }, kind);
  if (res.status === 'blocked') throw badInput(res.reason || '转回内联失败');
  await writeHubDoc(locH, res.doc);
  return {
    status: 'ok' as const, ...hubBase(loc), demo: res.demo!.name, style: res.style!.name,
    link: style.link, sizes: slotSizes(kind, cur.slots), missing: cur.missing, summary: hubSummary(res.doc),
  };
}

export function renderLink(d: Awaited<ReturnType<typeof linkStyle>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将把 ${r.demo}@${r.style} 链接到本地文件 ${r.wouldLink || ''}`;
  if (r.status === 'skipped') return `跳过：${r.reason}（${r.demo}@${r.style}）`;
  const link = r.link || {};
  return `已链接：${r.demo}@${r.style} → ${link.html}${link.css ? `（css: ${link.css}）` : ''}${link.js ? `（js: ${link.js}）` : ''} · 根目录 ${r.fileRoot || ''}`;
}

export function renderUnlink(d: Awaited<ReturnType<typeof unlinkStyle>>) {
  const r = d as Record<string, any>;
  if (r.dryRun) return `试运行（未落盘）：将把 ${r.demo}@${r.style} 转回内联（源码按文件内容写入 JSON）`;
  const sizes = r.sizes as Record<string, number> | undefined;
  const sizeText = sizes ? Object.entries(sizes).map(([k, v]) => `${k} ${v}`).join(' / ') : '';
  return `已转回内联：${r.demo}@${r.style}（${sizeText || '空'}）· 文件保留在根目录`;
}

/** 供 hub-service 的 addStyle --copy-from 使用：源风格是链接模式时先读盘成内联源码。 */
export async function linkedStyleSlots(kind: HubKind, loc: HubLocated, demoName: unknown, styleName: unknown): Promise<Record<string, string> | null> {
  if (kind !== 'html-hub') return null;
  const demo = hubFindDemo(loc.doc, demoName);
  if (!demo) return null;
  const style = hubStyleOf(demo, styleName);
  if (!style?.link) return null;
  const r = await readHubLinkSlots(style.link);
  return r.slots;
}
