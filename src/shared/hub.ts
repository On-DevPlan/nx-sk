// svg-hub / html-hub 的**共用值模型**（零依赖，前后端共用）。
//
// 两种 hub 是同构的：一个字段值里装着若干「演示（demo）」，每个演示可并存多套
// 「风格（style）」，每套风格有自己的源码槽位与最近 5 条编辑历史。
// 差异只在槽位：html-hub = html / css / js；svg-hub = svg / css / js。
//
// 迁移自 nx-ft 的 demo 案例管理（一场景多风格并存 + 每次保存把改动前推入历史 +
// 预览外壳组装）。html-hub 里一个演示（= 画廊的一张入口卡片 / 一个展示入口页）的长内容
// 住内置 field_data_long 一条记录，字段 JSON 只留元数据 + 演示级链接（demo.data）。
//
// 本文件只做形状归一、纯函数变更与预览外壳字符串拼装，不做 IO。
import type {
  FieldSubcommand, HubDemo, HubDoc, HubHistoryEntry, HubStyle,
} from './fields/types.ts';
import { formatHubLink, normalizeHubLink } from './hub-link.ts';
import { normalizeLongDataRef } from './long-data.ts';

export type HubKind = 'svg-hub' | 'html-hub';

export const HUB_HISTORY_KEEP = 5;
export const HUB_SCHEMAS: Record<HubKind, HubDoc['schema']> = {
  'svg-hub': 'nx-sk/svg-hub@1',
  'html-hub': 'nx-sk/html-hub@1',
};
export const HUB_SLOTS: Record<HubKind, readonly string[]> = {
  'svg-hub': ['svg', 'css', 'js'],
  'html-hub': ['html', 'css', 'js'],
};
export const HUB_META: Record<HubKind, { label: string; noun: string; slotLabels: Record<string, string> }> = {
  'svg-hub': { label: 'SVG 演示库', noun: '演示', slotLabels: { svg: 'SVG', css: 'CSS', js: 'JS' } },
  'html-hub': { label: 'HTML 原型库', noun: '原型', slotLabels: { html: 'HTML', css: 'CSS', js: 'JS' } },
};

/** 单个槽位的字符上限（防失控值把整份字段撑爆）。 */
const MAX_SLOT = 300_000;
const MAX_NAME = 80;
const MAX_TEXT = 2_000;
const MAX_TAGS = 12;

export function isHubKind(kind: unknown): kind is HubKind {
  return kind === 'svg-hub' || kind === 'html-hub';
}

function nowIso(): string {
  return new Date().toISOString();
}

function uid(prefix: string): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  const raw = c?.randomUUID ? c.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${raw}`;
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function cloneDoc(doc: HubDoc): HubDoc {
  return JSON.parse(JSON.stringify(doc)) as HubDoc;
}

function emptyHubDoc(kind: HubKind): HubDoc {
  return { v: 1, schema: HUB_SCHEMAS[kind], title: '', summary: '', demos: [], updatedAt: '' };
}

function normalizeTags(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string') list = raw.split(/[,，、;；]+/);
  const out: string[] = [];
  for (const item of list) {
    const t = String(item ?? '').trim().replace(/^#+/, '').toLowerCase();
    if (!t || t.length > 24) continue;
    if (!out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function normalizeSlots(raw: unknown, kind: HubKind): Record<string, string> {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const slot of HUB_SLOTS[kind]) {
    const v = o[slot];
    if (typeof v === 'string' && v) out[slot] = v.slice(0, MAX_SLOT);
    else out[slot] = '';
  }
  return out;
}

function normalizeHistoryEntry(raw: unknown, kind: HubKind): HubHistoryEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = clip(o.id, MAX_TEXT).trim();
  if (!id) return null;
  return {
    id,
    at: clip(o.at, MAX_TEXT).trim() || nowIso(),
    slots: normalizeSlots(o.slots, kind),
  };
}

function normalizeStyle(raw: unknown, kind: HubKind): HubStyle | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = clip(o.name, MAX_NAME).trim();
  if (!name) return null;
  const history = (Array.isArray(o.history) ? o.history : [])
    .map((h) => normalizeHistoryEntry(h, kind))
    .filter((h): h is HubHistoryEntry => !!h)
    .slice(0, HUB_HISTORY_KEEP);
  const style: HubStyle = {
    name,
    slots: normalizeSlots(o.slots, kind),
    history,
  };
  // 文件链接模式只属于 html-hub；svg-hub 的脏值里出现 link 也忽略。
  const link = kind === 'html-hub' ? normalizeHubLink(o.link) : undefined;
  if (link) style.link = link;
  // v17 第一版（按风格分片）的存量字段：读入保留，写时由 compact 折叠到演示级。
  const dataRef = kind === 'html-hub' ? normalizeLongDataRef(o.data) : null;
  if (dataRef) style.data = dataRef;
  const historyCount = Number(o.historyCount);
  if (Number.isFinite(historyCount) && historyCount > 0) style.historyCount = Math.trunc(historyCount);
  const sig = clip(o.sig, 64).trim();
  if (sig) style.sig = sig;
  const desc = clip(o.desc, MAX_TEXT).trim();
  if (desc) style.desc = desc;
  const createdAt = clip(o.createdAt, MAX_TEXT).trim();
  if (createdAt) style.createdAt = createdAt;
  const updatedAt = clip(o.updatedAt, MAX_TEXT).trim();
  if (updatedAt) style.updatedAt = updatedAt;
  return style;
}

function normalizeDemo(raw: unknown, kind: HubKind): HubDemo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = clip(o.name, MAX_NAME).trim();
  if (!name) return null;
  const styles = (Array.isArray(o.styles) ? o.styles : [])
    .map((s) => normalizeStyle(s, kind))
    .filter((s): s is HubStyle => !!s);
  // 演示至少要有一套风格才能预览/编辑：缺省补一套 default。
  if (!styles.length) styles.push({ name: 'default', slots: normalizeSlots(null, kind), history: [] });
  const active = clip(o.activeStyle, MAX_NAME).trim();
  const demo: HubDemo = {
    id: clip(o.id, MAX_NAME).trim() || uid('d'),
    name,
    tags: normalizeTags(o.tags),
    activeStyle: styles.some((s) => s.name === active) ? active : styles[0].name,
    styles,
  };
  const label = clip(o.label, MAX_TEXT).trim();
  if (label) demo.label = label;
  const desc = clip(o.desc, MAX_TEXT).trim();
  if (desc) demo.desc = desc;
  // html-hub：演示级 long-data 链接（一张入口卡片的整张内容）+ 内容指纹。
  const dataRef = kind === 'html-hub' ? normalizeLongDataRef(o.data) : null;
  if (dataRef) demo.data = dataRef;
  const sig = clip(o.sig, 64).trim();
  if (sig) demo.sig = sig;
  const updatedAt = clip(o.updatedAt, MAX_TEXT).trim();
  if (updatedAt) demo.updatedAt = updatedAt;
  return demo;
}

/** 任意输入 → HubDoc（空/坏输入给空文档：读侧不能因一条坏值把条目打挂）。 */
export function parseHubDoc(raw: unknown, kind: HubKind): HubDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return emptyHubDoc(kind);
    try { value = JSON.parse(text); } catch { return emptyHubDoc(kind); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyHubDoc(kind);
  const o = value as Record<string, unknown>;
  const doc: HubDoc = {
    v: 1,
    schema: HUB_SCHEMAS[kind],
    title: clip(o.title, MAX_TEXT).trim(),
    summary: clip(o.summary, MAX_TEXT).trim(),
    demos: (Array.isArray(o.demos) ? o.demos : [])
      .map((d) => normalizeDemo(d, kind))
      .filter((d): d is HubDemo => !!d),
    updatedAt: clip(o.updatedAt, MAX_TEXT).trim(),
  };
  // 同名演示只留第一个（名称是定位键）。
  const seen = new Set<string>();
  doc.demos = doc.demos.filter((d) => (seen.has(d.name) ? false : (seen.add(d.name), true)));
  return doc;
}

/** 是否有可展示内容（空文档不落盘：coerce 返回 null）。 */
export function hubHasContent(doc: HubDoc): boolean {
  return doc.demos.length > 0 || !!doc.title?.trim() || !!doc.summary?.trim();
}

export function hubCounts(doc: HubDoc): { demos: number; styles: number } {
  return {
    demos: doc.demos.length,
    styles: doc.demos.reduce((n, d) => n + d.styles.length, 0),
  };
}

export function hubSummary(doc: HubDoc): string {
  const { demos, styles } = hubCounts(doc);
  return `${demos} 个演示 · ${styles} 套风格`;
}

export function hubDemoLabel(demo: HubDemo): string {
  return demo.label?.trim() || demo.name;
}

export function hubFindDemo(doc: HubDoc, raw: unknown): HubDemo | undefined {
  const key = String(raw ?? '').trim();
  if (!key) return undefined;
  return doc.demos.find((d) => d.name === key)
    || doc.demos.find((d) => d.id === key)
    || doc.demos.find((d) => hubDemoLabel(d) === key);
}

export function hubActiveStyle(demo: HubDemo): HubStyle | undefined {
  return demo.styles.find((s) => s.name === demo.activeStyle) || demo.styles[0];
}

/** 画廊搜索 / 标签筛选：标签全部命中 + 关键词命中名称 / 展示名 / 描述 / 标签。 */
export function hubDemoMatches(demo: HubDemo, search: string, tags: string[]): boolean {
  if (tags.length && !tags.every((t) => demo.tags.includes(t))) return false;
  const q = String(search ?? '').trim().toLowerCase();
  if (!q) return true;
  return [demo.name, demo.label || '', demo.desc || '', ...demo.tags]
    .some((x) => String(x).toLowerCase().includes(q));
}

export function hubStyleOf(demo: HubDemo, raw: unknown): HubStyle | undefined {
  const key = String(raw ?? '').trim();
  if (!key) return undefined;
  return demo.styles.find((s) => s.name === key);
}

/** CLI / 模板的人读行。 */
export function formatHubDoc(doc: HubDoc, kind: HubKind): string[] {
  const meta = HUB_META[kind];
  const lines: string[] = [hubSummary(doc)];
  if (doc.title?.trim()) lines.push(doc.title.trim());
  if (doc.summary?.trim()) lines.push(doc.summary.trim());
  if (!doc.demos.length) {
    lines.push(`（还没有${meta.noun}：用 nx-sk ${kind} add --demo <名称> 新建）`);
    return lines;
  }
  for (const demo of doc.demos) {
    const tags = demo.tags.length ? ` · #${demo.tags.join(' #')}` : '';
    const longTag = demo.data ? `  [长数据 ${demo.data}]` : '';
    lines.push(`${hubDemoLabel(demo)}（${demo.name}）· ${demo.styles.length} 套风格${tags}${longTag}`);
    for (const style of demo.styles) {
      const mark = style.name === demo.activeStyle ? '*' : ' ';
      const sizes = HUB_SLOTS[kind]
        .filter((slot) => (style.slots[slot] || '').trim())
        .map((slot) => `${meta.slotLabels[slot]} ${(style.slots[slot] || '').length}`)
        .join(' / ');
      const tail = style.link
        ? `  [${formatHubLink(style.link)}]`
        : sizes
          ? `  [${sizes}${style.historyCount ? ` / 历史 ${style.historyCount}` : ''}]`
          : style.historyCount
            ? `  [长数据 · 历史 ${style.historyCount}]`
            : '  [空]';
      lines.push(`  ${mark}${style.name}${style.desc ? `  ${style.desc}` : ''}${tail}`);
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
// 纯函数变更。每个操作返回 { status, doc, reason? }，不抛：
// 后端模块（CLI）把 blocked 转成可读报错/结果，面板直接用返回结果刷新草稿。
// ---------------------------------------------------------------------------

export interface HubOpResult {
  status: 'ok' | 'skipped' | 'blocked';
  reason?: string;
  doc: HubDoc;
  demo?: HubDemo;
  style?: HubStyle;
  changed?: string[];
  historyCount?: number;
  snapshot?: HubHistoryEntry;
}

function fail(doc: HubDoc, reason: string): HubOpResult {
  return { status: 'blocked', reason, doc };
}

/** 演示名合法性与规范化（不允许分隔符 / 控制字符）。 */
export function normalizeDemoName(raw: unknown): string {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
}

function validDemoName(name: string): boolean {
  return !!name && !/[\\/\u0000-\u001f]/.test(name);
}

function touch(doc: HubDoc): HubDoc {
  doc.updatedAt = nowIso();
  return doc;
}

export interface HubDemoInput {
  name?: unknown;
  label?: unknown;
  desc?: unknown;
  tags?: unknown;
  style?: unknown;
  descStyle?: unknown;
  slots?: Record<string, unknown>;
  /** 文件链接模式（仅 html-hub）：给了就清空内联 slots，只存相对链接。 */
  link?: unknown;
}

/** 新建演示（带第一套风格，默认 default）。 */
export function hubAddDemo(doc: HubDoc, input: HubDemoInput, kind: HubKind): HubOpResult {
  const name = normalizeDemoName(input.name);
  if (!validDemoName(name)) return fail(doc, `演示名不能为空，也不能含 / 或控制字符：${JSON.stringify(input.name ?? '')}`);
  if (hubFindDemo(doc, name)) return { status: 'skipped', reason: '演示已存在', doc, demo: hubFindDemo(doc, name) };
  const styleName = normalizeDemoName(input.style) || 'default';
  if (/[\\/\u0000-\u001f]/.test(styleName)) return fail(doc, `风格名不合法：${styleName}`);
  const next = cloneDoc(doc);
  const link = kind === 'html-hub' ? normalizeHubLink(input.link) : undefined;
  const style: HubStyle = {
    name: styleName,
    slots: link ? normalizeSlots(null, kind) : normalizeSlots(input.slots, kind),
    history: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  if (link) style.link = link;
  const styleDesc = clip(input.descStyle, MAX_TEXT).trim();
  if (styleDesc) style.desc = styleDesc;
  const demo: HubDemo = {
    id: uid('d'),
    name,
    tags: normalizeTags(input.tags),
    activeStyle: styleName,
    styles: [style],
    updatedAt: nowIso(),
  };
  const label = clip(input.label, MAX_TEXT).trim();
  if (label) demo.label = label;
  const desc = clip(input.desc, MAX_TEXT).trim();
  if (desc) demo.desc = desc;
  next.demos.push(demo);
  touch(next);
  return { status: 'ok', doc: next, demo, style };
}

/** 删除演示。 */
export function hubRemoveDemo(doc: HubDoc, rawName: unknown): HubOpResult {
  const demo = hubFindDemo(doc, rawName);
  if (!demo) return fail(doc, `演示不存在：${String(rawName ?? '').trim()}`);
  const next = cloneDoc(doc);
  next.demos = next.demos.filter((d) => d.name !== demo.name);
  touch(next);
  return { status: 'ok', doc: next };
}

/** 改演示元信息：--to 改演示名，--label / --desc / --tags 改展示信息（至少给一项）。 */
export function hubUpdateDemo(doc: HubDoc, input: {
  name?: unknown; to?: unknown; label?: unknown; desc?: unknown; tags?: unknown;
}): HubOpResult {
  const demo = hubFindDemo(doc, input.name);
  if (!demo) return fail(doc, `演示不存在：${String(input.name ?? '').trim()}`);
  const to = input.to === undefined ? undefined : normalizeDemoName(input.to);
  if (to !== undefined) {
    if (!validDemoName(to)) return fail(doc, `新演示名不合法：${JSON.stringify(input.to ?? '')}`);
    if (to !== demo.name) {
      const hit = doc.demos.find((d) => d.name === to);
      if (hit && hit !== demo) return fail(doc, `演示名已被占用：${to}`);
    }
  }
  const next = cloneDoc(doc);
  const target = next.demos.find((d) => d.name === demo.name)!;
  if (to !== undefined && to !== target.name) target.name = to;
  if (typeof input.label === 'string') {
    const label = clip(input.label, MAX_TEXT).trim();
    if (label) target.label = label;
    else delete target.label;
  }
  if (typeof input.desc === 'string') {
    const desc = clip(input.desc, MAX_TEXT).trim();
    if (desc) target.desc = desc;
    else delete target.desc;
  }
  if (input.tags !== undefined) target.tags = normalizeTags(input.tags);
  target.updatedAt = nowIso();
  touch(next);
  const updated = next.demos.find((d) => d.name === target.name);
  return { status: 'ok', doc: next, demo: updated };
}

/** 新增风格（--copy-from 复制现有风格；否则用传入源码；都没有给空骨架）。 */
export function hubAddStyle(doc: HubDoc, input: {
  demo?: unknown; style?: unknown; copyFrom?: unknown; desc?: unknown; slots?: Record<string, unknown>;
}, kind: HubKind): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const styleName = normalizeDemoName(input.style);
  if (!styleName || /[\\/\u0000-\u001f]/.test(styleName)) return fail(doc, `风格名不合法：${JSON.stringify(input.style ?? '')}`);
  const existing = hubStyleOf(demo, styleName);
  if (existing) return { status: 'skipped', reason: '风格已存在', doc, demo, style: existing };
  if (input.copyFrom && input.slots && Object.values(input.slots).some((v) => String(v ?? '').trim())) {
    return fail(doc, '--copy-from 与源码槽位互斥，只能给一个');
  }
  const next = cloneDoc(doc);
  const target = hubFindDemo(next, demo.name)!;
  let slots = normalizeSlots(input.slots, kind);
  if (input.copyFrom) {
    const from = hubStyleOf(target, input.copyFrom);
    if (!from) return fail(doc, `来源风格不存在：${String(input.copyFrom ?? '').trim()}（现有：${target.styles.map((s) => s.name).join('、') || '无'}）`);
    slots = { ...from.slots };
  }
  const style: HubStyle = { name: styleName, slots, history: [], createdAt: nowIso(), updatedAt: nowIso() };
  const desc = clip(input.desc, MAX_TEXT).trim();
  if (desc) style.desc = desc;
  target.styles.push(style);
  target.activeStyle = styleName;
  target.updatedAt = nowIso();
  touch(next);
  return { status: 'ok', doc: next, demo: target, style };
}

/** 切换当前风格。 */
export function hubSwitchStyle(doc: HubDoc, input: { demo?: unknown; style?: unknown }): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const style = hubStyleOf(demo, input.style);
  if (!style) return fail(doc, `风格不存在：${String(input.style ?? '').trim()}（现有：${demo.styles.map((s) => s.name).join('、') || '无'}）`);
  if (demo.activeStyle === style.name) return { status: 'skipped', reason: '已是当前风格', doc, demo, style };
  const next = cloneDoc(doc);
  const target = hubFindDemo(next, demo.name)!;
  target.activeStyle = style.name;
  target.updatedAt = nowIso();
  touch(next);
  return { status: 'ok', doc: next, demo: target, style };
}

/** 删除风格（演示至少保留一套风格）。 */
export function hubRemoveStyle(doc: HubDoc, input: { demo?: unknown; style?: unknown }): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const style = hubStyleOf(demo, input.style);
  if (!style) return fail(doc, `风格不存在：${String(input.style ?? '').trim()}（现有：${demo.styles.map((s) => s.name).join('、') || '无'}）`);
  if (demo.styles.length <= 1) return fail(doc, '这是演示唯一的风格，不能删除（要取舍请先新增另一套风格）');
  const next = cloneDoc(doc);
  const target = hubFindDemo(next, demo.name)!;
  target.styles = target.styles.filter((s) => s.name !== style.name);
  if (target.activeStyle === style.name) target.activeStyle = target.styles[0]?.name;
  target.updatedAt = nowIso();
  touch(next);
  return { status: 'ok', doc: next, demo: target };
}

/** 设置风格描述（空串 = 清除）。 */
export function hubSetStyleDesc(doc: HubDoc, input: { demo?: unknown; style?: unknown; desc?: unknown }): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const style = hubStyleOf(demo, input.style);
  if (!style) return fail(doc, `风格不存在：${String(input.style ?? '').trim()}`);
  const desc = clip(input.desc, MAX_TEXT).trim();
  const next = cloneDoc(doc);
  const target = hubStyleOf(hubFindDemo(next, demo.name)!, style.name)!;
  if (desc) target.desc = desc;
  else delete target.desc;
  target.updatedAt = nowIso();
  touch(next);
  return { status: 'ok', doc: next, demo: hubFindDemo(next, demo.name), style: target };
}

/** 写入风格源码（自动建风格；有变化才把改动前推入历史，最多留 5 条）。 */
export function hubPutSlots(doc: HubDoc, input: {
  demo?: unknown; style?: unknown; slots?: Record<string, unknown>;
}, kind: HubKind): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const styleName = normalizeDemoName(input.style);
  if (!styleName || /[\\/\u0000-\u001f]/.test(styleName)) return fail(doc, `风格名不合法：${JSON.stringify(input.style ?? '')}`);
  const incoming = input.slots && typeof input.slots === 'object' ? input.slots : {};
  const keys = Object.keys(incoming).filter((k) => HUB_SLOTS[kind].includes(k));
  if (!keys.length) return fail(doc, `没有要保存的内容（可用槽位：${HUB_SLOTS[kind].map((s) => '--code-' + s).join(' / ')}）`);

  const next = cloneDoc(doc);
  const target = hubFindDemo(next, demo.name)!;
  let style = hubStyleOf(target, styleName);
  if (!style) {
    style = { name: styleName, slots: normalizeSlots(null, kind), history: [], createdAt: nowIso(), updatedAt: nowIso() };
    target.styles.push(style);
    target.activeStyle = styleName;
  }
  const normalized = normalizeSlots({ ...style.slots, ...incoming }, kind);
  const touched = keys.filter((k) => String(incoming[k] ?? '').slice(0, MAX_SLOT) !== (style!.slots[k] || ''));
  if (!touched.length) return { status: 'skipped', reason: '内容无变化', doc, demo, style };

  const snapshot: HubHistoryEntry = {
    id: uid('h'),
    at: nowIso(),
    slots: normalizeSlots(style.slots, kind),
  };
  style.history = [snapshot, ...(style.history || [])].slice(0, HUB_HISTORY_KEEP);
  style.slots = normalized;
  style.updatedAt = nowIso();
  target.updatedAt = nowIso();
  touch(next);
  return { status: 'ok', doc: next, demo: target, style, changed: touched, historyCount: style.history.length };
}

/** 列出某风格的编辑历史（不含快照源码，只给 id / at）。 */
export function hubListHistory(doc: HubDoc, input: { demo?: unknown; style?: unknown }): {
  status: 'ok' | 'blocked'; reason?: string; keep: number; history: Array<{ id: string; at: string }>;
} {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return { status: 'blocked', reason: `演示不存在：${String(input.demo ?? '').trim()}`, keep: HUB_HISTORY_KEEP, history: [] };
  const style = hubStyleOf(demo, input.style || demo.activeStyle);
  if (!style) return { status: 'blocked', reason: `风格不存在：${String(input.style ?? '').trim()}`, keep: HUB_HISTORY_KEEP, history: [] };
  return {
    status: 'ok',
    keep: HUB_HISTORY_KEEP,
    history: (style.history || []).map((h) => ({ id: h.id, at: h.at })),
  };
}

/** 读取某条历史快照的源码。 */
export function hubReadHistory(doc: HubDoc, input: { demo?: unknown; style?: unknown; snapshot?: unknown }): {
  status: 'ok' | 'blocked'; reason?: string; snapshot?: HubHistoryEntry; style?: string; demo?: string;
} {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return { status: 'blocked', reason: `演示不存在：${String(input.demo ?? '').trim()}` };
  const style = hubStyleOf(demo, input.style || demo.activeStyle);
  if (!style) return { status: 'blocked', reason: `风格不存在：${String(input.style ?? '').trim()}` };
  const id = String(input.snapshot ?? '').trim();
  const hit = (style.history || []).find((h) => h.id === id);
  if (!hit) return { status: 'blocked', reason: `历史快照不存在：${id || '（未指定 --snapshot）'}` };
  return { status: 'ok', demo: demo.name, style: style.name, snapshot: { ...hit, slots: { ...hit.slots } } };
}

/** 恢复历史快照到当前（先把当前状态推入历史，可再回滚）。 */
export function hubRestoreHistory(doc: HubDoc, input: { demo?: unknown; style?: unknown; snapshot?: unknown }, kind: HubKind): HubOpResult {
  const demo = hubFindDemo(doc, input.demo);
  if (!demo) return fail(doc, `演示不存在：${String(input.demo ?? '').trim()}`);
  const style = hubStyleOf(demo, input.style || demo.activeStyle);
  if (!style) return fail(doc, `风格不存在：${String(input.style ?? '').trim()}`);
  const id = String(input.snapshot ?? '').trim();
  const hit = (style.history || []).find((h) => h.id === id);
  if (!hit) return fail(doc, `历史快照不存在：${id || '（未指定 --snapshot）'}`);
  const next = cloneDoc(doc);
  const target = hubStyleOf(hubFindDemo(next, demo.name)!, style.name)!;
  const current: HubHistoryEntry = {
    id: uid('h'),
    at: nowIso(),
    slots: normalizeSlots(target.slots, kind),
  };
  target.history = [current, ...(target.history || [])].slice(0, HUB_HISTORY_KEEP);
  // 恢复 = 把快照内容写回当前；「恢复前」已入历史，最多留 5 条（被恢复的快照也留在历史里，可再切回）。
  target.slots = normalizeSlots(hit.slots, kind);
  target.updatedAt = nowIso();
  const tDemo = hubFindDemo(next, demo.name)!;
  tDemo.updatedAt = nowIso();
  touch(next);
  return {
    status: 'ok',
    doc: next,
    demo: tDemo,
    style: hubStyleOf(tDemo, style.name),
    snapshot: hit,
    historyCount: target.history.length,
  };
}

// 预览外壳组装拆到 ./hub-preview.ts；这里只做转出，保持既有 import 路径不变。
export { buildHtmlPreview, buildSvgPreview, hubPreviewDocument } from './hub-preview.ts';

/** 字段自描述的子命令表（两种 hub 的命令集相同；html-hub 另有文件链接两条）。 */
export function hubSubcommands(kind: HubKind): FieldSubcommand[] {
  const list: FieldSubcommand[] = [
    { cli: `${kind} list`, summary: '列出演示（名称 / 标签 / 风格数）' },
    { cli: `${kind} get`, summary: '读字段里的演示与源码（可指定 --demo / --style；--demo --all-styles 读整张卡片）' },
    { cli: `${kind} add`, summary: '新建演示（带第一套风格与源码）' },
  ];
  if (kind === 'html-hub') {
    list.push(
      { cli: 'html-hub link', summary: '把演示/风格链接到本地文件组（导入到 ~/nx-sk/html-hub/）' },
      { cli: 'html-hub unlink', summary: '文件链接模式的风格转回内联（源码落回 JSON）' },
      { cli: 'html-hub file', summary: '查看/读取文件链接模式下的本地文件（HTTP 原样流供预览）' },
    );
  }
  list.push(
    { cli: `${kind} put`, summary: '保存一套风格的源码（自动进编辑历史）' },
    { cli: `${kind} rm`, summary: '删除一个演示' },
    { cli: `${kind} update`, summary: '改演示名称 / 展示名 / 描述 / 标签' },
    { cli: `${kind} style add`, summary: '新增一套风格（可 --copy-from 复制现有风格）' },
    { cli: `${kind} style switch`, summary: '切换当前风格' },
    { cli: `${kind} style rm`, summary: '删除一套风格' },
    { cli: `${kind} history list`, summary: '列出某风格的编辑历史（最近 5 条）' },
    { cli: `${kind} history read`, summary: '读取某条历史快照的源码' },
    { cli: `${kind} history restore`, summary: '恢复历史快照到当前' },
  );
  return list;
}
