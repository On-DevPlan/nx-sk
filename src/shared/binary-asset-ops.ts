// rive / blender 字段的**纯算子**（与 shared/hub.ts 同口径，供面板与 CLI 共用）。
// 所有变更返回新文档（不改入参），空/非法操作返回 {status:'blocked'|'skipped'|'notFound', reason}。
import type { BinaryAssetDoc, BinaryAssetItem, BinaryAssetKind, BinaryAssetRef, BinaryAssetStyle } from './binary-asset.ts';
import {
  BINARY_HISTORY_KEEP,
  binaryAssetItemOf, binaryAssetStyleOf, parseAssetRef,
} from './binary-asset.ts';

function nowIso(): string {
  return new Date().toISOString();
}

function uid(prefix: string): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  const raw = c?.randomUUID ? c.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${raw}`;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export interface BinaryAssetResult {
  status: 'ok' | 'skipped' | 'blocked' | 'notFound';
  reason?: string;
  doc?: BinaryAssetDoc;
  item?: BinaryAssetItem;
  style?: BinaryAssetStyle;
  changed?: string[];
  historyCount?: number;
  /** style add / rm 后的风格名清单（切换后的当前风格名见 activeStyle）。 */
  styles?: string[];
  /** switchStyle 后的当前风格名。 */
  activeStyle?: string;
}

function touch(doc: BinaryAssetDoc): BinaryAssetDoc {
  const next = clone(doc);
  next.updatedAt = nowIso();
  return next;
}

/** 新增资产项（带第一套风格）；重名返回 skipped。 */
export function assetAddItem(
  doc: BinaryAssetDoc,
  opts: { name: string; label?: string; desc?: string; style?: string; tags?: string[]; ref?: unknown },
  kind: BinaryAssetKind,
): BinaryAssetResult {
  const name = String(opts.name || '').trim();
  if (!name) return { status: 'blocked', reason: '资产名不能为空' };
  if (binaryAssetItemOf(doc, name)) return { status: 'skipped', reason: `资产「${name}」已存在` };
  let ref: BinaryAssetRef | null = null;
  if (opts.ref !== undefined && opts.ref !== null && opts.ref !== '') {
    try { ref = parseAssetRef(opts.ref, kind); }
    catch (e) { return { status: 'blocked', reason: (e as Error).message }; }
  }
  const styleName = String(opts.style || 'default').trim() || 'default';
  const style: BinaryAssetStyle = {
    name: styleName,
    ref,
    history: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  const item: BinaryAssetItem = {
    id: uid('a'),
    name,
    tags: Array.isArray(opts.tags) ? opts.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [],
    styles: [style],
    activeStyle: styleName,
    updatedAt: nowIso(),
  };
  if (opts.label?.trim()) item.label = opts.label.trim();
  if (opts.desc?.trim()) item.desc = opts.desc.trim();
  const next = touch(doc);
  next.items.push(item);
  return { status: 'ok', doc: next, item, style };
}

/** 替换某套风格的资产引用：有变化才把改动前推入历史（最多 5 条）。 */
export function assetPutRef(
  doc: BinaryAssetDoc,
  opts: { item: string; style?: string; ref: unknown },
  kind: BinaryAssetKind,
): BinaryAssetResult {
  const item = binaryAssetItemOf(doc, String(opts.item || '').trim());
  if (!item) return { status: 'notFound', reason: `资产不存在：${opts.item}（可用：${doc.items.map((x) => x.name).join(', ') || '无'}）` };
  let ref: BinaryAssetRef;
  try { ref = parseAssetRef(opts.ref, kind); }
  catch (e) { return { status: 'blocked', reason: (e as Error).message }; }
  const styleName = String(opts.style || item.activeStyle || 'default').trim() || 'default';
  const next = touch(doc);
  const target = next.items.find((x) => x.name === item.name)!;
  let style = target.styles.find((s) => s.name === styleName);
  if (!style) {
    style = { name: styleName, ref: null, history: [], createdAt: nowIso() };
    target.styles.push(style);
  }
  const before = style.ref;
  if (JSON.stringify(before) === JSON.stringify(ref)) {
    return { status: 'skipped', reason: '资产内容没有变化', doc: next, item: target, style };
  }
  if (before) {
    style.history = [{ id: uid('h'), at: nowIso(), ref: clone(before) }, ...(style.history || [])]
      .slice(0, BINARY_HISTORY_KEEP);
  }
  style.ref = ref;
  style.updatedAt = nowIso();
  target.activeStyle = styleName;
  target.updatedAt = nowIso();
  return {
    status: 'ok', doc: next, item: target, style,
    changed: [before?.filename || '', ref.filename].filter(Boolean),
    historyCount: style.history.length,
  };
}

/** 新增风格（可复制当前风格的资产引用）。 */
export function assetAddStyle(
  doc: BinaryAssetDoc,
  opts: { item: string; style: string; desc?: string; copyFrom?: string },
): BinaryAssetResult {
  const item = binaryAssetItemOf(doc, String(opts.item || '').trim());
  if (!item) return { status: 'notFound', reason: `资产不存在：${opts.item}` };
  const name = String(opts.style || '').trim();
  if (!name) return { status: 'blocked', reason: '风格名不能为空' };
  if (item.styles.some((s) => s.name === name)) return { status: 'skipped', reason: `风格「${name}」已存在` };
  const source = opts.copyFrom ? item.styles.find((s) => s.name === opts.copyFrom) : binaryAssetStyleOf(item, item.activeStyle);
  const next = touch(doc);
  const target = next.items.find((x) => x.name === item.name)!;
  const style: BinaryAssetStyle = {
    name,
    ref: source?.ref ? clone(source.ref) : null,
    history: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  if (opts.desc?.trim()) style.desc = opts.desc.trim();
  target.styles.push(style);
  target.activeStyle = name;
  target.updatedAt = nowIso();
  return { status: 'ok', doc: next, item: target, style, styles: target.styles.map((s) => s.name) };
}

/** 切换默认风格。 */
export function assetSwitchStyle(doc: BinaryAssetDoc, opts: { item: string; style: string }): BinaryAssetResult {
  const item = binaryAssetItemOf(doc, String(opts.item || '').trim());
  if (!item) return { status: 'notFound', reason: `资产不存在：${opts.item}` };
  const style = item.styles.find((s) => s.name === String(opts.style || '').trim());
  if (!style) return { status: 'notFound', reason: `风格不存在：${opts.style}（可用：${item.styles.map((s) => s.name).join(', ')}）` };
  if (item.activeStyle === style.name) return { status: 'skipped', doc };
  const next = touch(doc);
  const target = next.items.find((x) => x.name === item.name)!;
  target.activeStyle = style.name;
  target.updatedAt = nowIso();
  return { status: 'ok', doc: next, item: target, style, activeStyle: style.name };
}

/** 删除风格（至少保留一套）。 */
export function assetRemoveStyle(doc: BinaryAssetDoc, opts: { item: string; style: string }): BinaryAssetResult {
  const item = binaryAssetItemOf(doc, String(opts.item || '').trim());
  if (!item) return { status: 'notFound', reason: `资产不存在：${opts.item}` };
  if (item.styles.length <= 1) return { status: 'blocked', reason: '每项资产至少保留一套风格' };
  const target = item.styles.find((s) => s.name === String(opts.style || '').trim());
  if (!target) return { status: 'notFound', reason: `风格不存在：${opts.style}` };
  const next = touch(doc);
  const nextItem = next.items.find((x) => x.name === item.name)!;
  nextItem.styles = nextItem.styles.filter((s) => s.name !== target.name);
  if (nextItem.activeStyle === target.name) nextItem.activeStyle = nextItem.styles[0].name;
  nextItem.updatedAt = nowIso();
  return { status: 'ok', doc: next, item: nextItem, styles: nextItem.styles.map((s) => s.name) };
}

/** 从编辑历史回滚：先把当前状态推入历史，再写回快照。 */
export function assetRestoreHistory(
  doc: BinaryAssetDoc,
  opts: { item: string; style?: string; snapshot: string },
): BinaryAssetResult {
  const item = binaryAssetItemOf(doc, String(opts.item || '').trim());
  if (!item) return { status: 'notFound', reason: `资产不存在：${opts.item}` };
  const styleName = String(opts.style || item.activeStyle || 'default').trim();
  const style = item.styles.find((s) => s.name === styleName);
  if (!style) return { status: 'notFound', reason: `风格不存在：${styleName}` };
  const snap = (style.history || []).find((h) => h.id === String(opts.snapshot || '').trim());
  if (!snap) return { status: 'blocked', reason: `历史快照不存在：${opts.snapshot}` };
  const next = touch(doc);
  const nextItem = next.items.find((x) => x.name === item.name)!;
  const nextStyle = nextItem.styles.find((s) => s.name === styleName)!;
  nextStyle.history = [
    ...(nextStyle.ref ? [{ id: uid('h'), at: nowIso(), ref: clone(nextStyle.ref) }] : []),
    ...nextStyle.history.filter((h) => h.id !== snap.id),
  ].slice(0, BINARY_HISTORY_KEEP);
  nextStyle.ref = snap.ref ? clone(snap.ref) : null;
  nextStyle.updatedAt = nowIso();
  nextItem.updatedAt = nowIso();
  return { status: 'ok', doc: next, item: nextItem, style: nextStyle, historyCount: nextStyle.history.length };
}

/** 删除资产项。 */
export function assetRemoveItem(doc: BinaryAssetDoc, name: string): BinaryAssetResult {
  const key = String(name || '').trim();
  if (!binaryAssetItemOf(doc, key)) return { status: 'notFound', reason: `资产不存在：${key}` };
  const next = touch(doc);
  next.items = next.items.filter((it) => it.name !== key);
  return { status: 'ok', doc: next };
}

/** 更新资产项元信息（name / label / desc / tags）。 */
export function assetUpdateItem(
  doc: BinaryAssetDoc,
  opts: { item: string; to?: string; label?: string; desc?: string; tags?: string[] | string },
): BinaryAssetResult {
  const key = String(opts.item || '').trim();
  const item = binaryAssetItemOf(doc, key);
  if (!item) return { status: 'notFound', reason: `资产不存在：${key}` };
  const to = String(opts.to || '').trim();
  if (to && to !== key && binaryAssetItemOf(doc, to)) return { status: 'blocked', reason: `资产「${to}」已存在` };
  const next = touch(doc);
  const target = next.items.find((it) => it.name === key)!;
  if (to) target.name = to;
  if (opts.label !== undefined) target.label = String(opts.label).trim();
  if (opts.desc !== undefined) target.desc = String(opts.desc).trim();
  if (opts.tags !== undefined) {
    const raw = Array.isArray(opts.tags) ? opts.tags : String(opts.tags).split(/[,，、;；]+/);
    target.tags = raw.map((t) => String(t).trim().replace(/^#+/, '').toLowerCase()).filter(Boolean).slice(0, 12);
  }
  target.updatedAt = nowIso();
  return { status: 'ok', doc: next, item: target };
}

/** 当前风格的文件名 / 大小元信息（预览与 CLI 共用）。 */
export function assetCurrentMeta(doc: BinaryAssetDoc, name: string, style?: string): BinaryAssetRef | null {
  const item = binaryAssetItemOf(doc, name);
  if (!item) return null;
  return binaryAssetStyleOf(item, style || item.activeStyle)?.ref || null;
}

