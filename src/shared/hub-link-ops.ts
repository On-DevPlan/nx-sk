// html-hub 文件链接模式的**纯函数变更**（零依赖，不碰磁盘）。
//
// 与 shared/hub.ts 的内联算子同口径：返回 { status, doc, reason? }，不抛。
// 文件 IO / 导入 / 读写盘都在 core/hub-files.ts，由 core/hub-file-service.ts 串起来。
import type { HubDoc } from './fields/types.ts';
import { hubFindDemo, hubStyleOf, normalizeDemoName, HUB_SLOTS, type HubKind, type HubOpResult } from './hub.ts';
import { normalizeHubLink, sameHubLink } from './hub-link.ts';

const HISTORY_KEEP = 5;
const MAX_SLOT = 300_000;

function nowIso(): string {
  return new Date().toISOString();
}

function historyId(): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  const raw = c?.randomUUID ? c.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `h_${raw}`;
}

function emptySlots(kind: HubKind): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slot of HUB_SLOTS[kind]) out[slot] = '';
  return out;
}

function clipSlots(raw: Record<string, unknown> | undefined, kind: HubKind): Record<string, string> {
  const out = emptySlots(kind);
  const o = raw && typeof raw === 'object' ? raw : {};
  for (const slot of HUB_SLOTS[kind]) {
    const v = o[slot];
    if (typeof v === 'string') out[slot] = v.slice(0, MAX_SLOT);
  }
  return out;
}

function validStyleName(raw: unknown): string | null {
  const s = normalizeDemoName(raw);
  if (!s || /[\\/\u0000-\u001f]/.test(s)) return null;
  return s;
}

/** 把演示的某套风格（不存在则新建）切到文件链接模式；旧内联源码推入历史。 */
export function hubLinkStyle(doc: HubDoc, input: {
  demo?: unknown; style?: unknown; link?: unknown;
}, kind: HubKind): HubOpResult {
  if (kind !== 'html-hub') return { status: 'blocked', reason: '只有 html-hub 支持文件链接模式', doc };
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return { status: 'blocked', reason: `演示不存在：${String(input.demo ?? '').trim()}`, doc };
  const link = normalizeHubLink(input.link);
  if (!link) return { status: 'blocked', reason: '文件链接不合法（需要 .html 相对路径，可带 css / js）', doc };
  const rawStyle = String(input.style ?? '').trim();
  const styleName = rawStyle ? validStyleName(rawStyle) : (demo.activeStyle || demo.styles[0]?.name || 'default');
  if (!styleName) return { status: 'blocked', reason: `风格名不合法：${JSON.stringify(input.style ?? '')}`, doc };
  const existing = hubStyleOf(demo, styleName);
  if (existing?.link && sameHubLink(existing.link, link)) {
    return { status: 'skipped', reason: '文件链接无变化', doc, demo, style: existing };
  }
  const next = JSON.parse(JSON.stringify(doc)) as HubDoc;
  const targetDemo = hubFindDemo(next, demo.name)!;
  let style = hubStyleOf(targetDemo, styleName);
  if (!style) {
    style = { name: styleName, slots: emptySlots(kind), history: [], createdAt: nowIso(), updatedAt: nowIso() };
    targetDemo.styles.push(style);
    targetDemo.activeStyle = styleName;
  } else if (HUB_SLOTS[kind].some((slot) => (style!.slots[slot] || '').trim())) {
    style.history = [
      { id: historyId(), at: nowIso(), slots: clipSlots(style.slots, kind) },
      ...(style.history || []),
    ].slice(0, HISTORY_KEEP);
  }
  style.link = link;
  style.slots = emptySlots(kind);
  style.updatedAt = nowIso();
  targetDemo.updatedAt = nowIso();
  next.updatedAt = nowIso();
  return { status: 'ok', doc: next, demo: targetDemo, style };
}

/** 把文件链接模式的风格转回内联模式：去掉 link，把给定源码写进 slots。 */
export function hubUnlinkStyle(doc: HubDoc, input: {
  demo?: unknown; style?: unknown; slots?: Record<string, unknown>;
}, kind: HubKind): HubOpResult {
  if (kind !== 'html-hub') return { status: 'blocked', reason: '只有 html-hub 支持文件链接模式', doc };
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return { status: 'blocked', reason: `演示不存在：${String(input.demo ?? '').trim()}`, doc };
  const rawStyle = String(input.style ?? '').trim();
  const style = hubStyleOf(demo, rawStyle || demo.activeStyle || '');
  if (!style) return { status: 'blocked', reason: `风格不存在：${rawStyle || '（未指定）'}`, doc };
  if (!style.link) return { status: 'blocked', reason: '这套风格不是文件链接模式（无需 unlink）', doc };
  const next = JSON.parse(JSON.stringify(doc)) as HubDoc;
  const target = hubStyleOf(hubFindDemo(next, demo.name)!, style.name)!;
  delete target.link;
  target.slots = clipSlots(input.slots, kind);
  target.updatedAt = nowIso();
  const tDemo = hubFindDemo(next, demo.name)!;
  tDemo.updatedAt = nowIso();
  next.updatedAt = nowIso();
  return { status: 'ok', doc: next, demo: tDemo, style: target };
}
