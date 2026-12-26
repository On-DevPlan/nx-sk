// rive / blender 字段的业务操作：CLI 与 HTTP 同源（面板走 HTTP 同一条 action）。
//
// 算子全在 shared/binary-asset-ops.ts；这里只负责「定位条目字段 → 调算子 → 过 coerce 写回 /
// 生成人读输出」。资产本体是 base64 引用，列表与 get 默认只出元信息，绝不打印 dataBase64。
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { badInput, notFound } from './errors.ts';
import {
  assetAddItem, assetAddStyle, assetCurrentMeta, assetPutRef, assetRemoveItem,
  assetRemoveStyle, assetRestoreHistory, assetSwitchStyle, assetUpdateItem,
} from '../shared/binary-asset-ops.ts';
import {
  BINARY_ASSET_META, assetRefMeta, binaryAssetStyleOf, binaryAssetSummary, formatSize, parseAssetRef,
} from '../shared/binary-asset.ts';
import type { BinaryAssetKind, BinaryAssetRef } from '../shared/binary-asset.ts';
import { locateBinaryAsset, writeBinaryAssetDoc, type BinaryAssetLocated } from './binary-asset-store.ts';

export interface BinaryAssetCtx {
  entry?: string;
  field?: string;
  item?: string;
  style?: string;
  label?: string;
  desc?: string;
  tags?: string[] | string;
  to?: string;
  'copy-from'?: string;
  'style-desc'?: string;
  file?: string;
  code?: string;
  out?: string;
  snapshot?: string;
  search?: string;
  tag?: string[] | string;
  'dry-run'?: boolean;
  [key: string]: unknown;
}

function base(loc: BinaryAssetLocated) {
  return {
    kind: loc.kind,
    entry: loc.entryId,
    entryTitle: loc.entryTitle,
    field: loc.fieldKey,
    fieldLabel: loc.fieldLabel,
  };
}

function blockedToError(res: { reason?: string }): never {
  const reason = res.reason || '操作被拒绝';
  throw /不存在/.test(reason) ? notFound(reason) : badInput(reason);
}

function styleBrief(kind: BinaryAssetKind, style: { name: string; desc?: string; ref: BinaryAssetRef | null; history: Array<{ id: string; at: string }> }, active?: string) {
  return {
    name: style.name,
    desc: style.desc || '',
    active: style.name === active,
    meta: assetRefMeta(style.ref),
    history: style.history.map((h) => ({ id: h.id, at: h.at })),
  };
}

function itemBrief(kind: BinaryAssetKind, item: { id: string; name: string; label?: string; desc?: string; tags: string[]; activeStyle?: string; styles: Array<{ name: string; desc?: string; ref: BinaryAssetRef | null; history: Array<{ id: string; at: string }> }> }) {
  return {
    id: item.id,
    name: item.name,
    label: item.label || '',
    display: item.label || item.name,
    desc: item.desc || '',
    tags: item.tags,
    activeStyle: item.activeStyle || '',
    styles: item.styles.map((s) => styleBrief(kind, s, item.activeStyle)),
  };
}

function requireItem(loc: BinaryAssetLocated, raw: unknown) {
  const name = String(raw ?? '').trim();
  const item = loc.doc.items.find((x) => x.name === name || x.label === name);
  if (!item) {
    throw notFound(`资产不存在：${name || '（未指定）'}——现有：${loc.doc.items.map((x) => x.name).join('、') || '（还没有资产）'}`);
  }
  return item;
}

/** --file 读本地文件成资产引用 JSON；--code 走已编码的引用 JSON（两条入口同口径）。 */
function refFromCtx(ctx: BinaryAssetCtx, kind: BinaryAssetKind): string {
  const meta = BINARY_ASSET_META[kind];
  if (ctx.file) {
    const path = String(ctx.file);
    let bytes: Buffer;
    try { bytes = readFileSync(path); }
    catch (e) { throw badInput(`读取资产文件失败：${path}（${(e as Error).message}）`); }
    const filename = path.replace(/\\/g, '/').split('/').pop() || 'asset.bin';
    let mime = meta.mime;
    if (kind === 'blender') mime = /\.glb$/i.test(filename) ? 'model/gltf-binary' : 'application/octet-stream';
    return JSON.stringify({
      format: 'base64',
      filename,
      mime,
      size: bytes.length,
      dataBase64: bytes.toString('base64'),
    });
  }
  if (ctx.code !== undefined && ctx.code !== null && ctx.code !== '') {
    // 先验证形状与扩展名，错误可读
    parseAssetRef(ctx.code, kind);
    return String(ctx.code);
  }
  throw badInput(`需要 --file <${meta.ext} 文件路径> 或 --code <资产引用 JSON>`);
}

/** 列出资产及风格元信息（不返回 base64）。 */
export async function list(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  const search = String(ctx.search ?? '').trim().toLowerCase();
  const tags = (Array.isArray(ctx.tag) ? ctx.tag : String(ctx.tag ?? '').split(/[,，、;；]+/))
    .map((x) => String(x ?? '').trim().replace(/^#+/, '').toLowerCase()).filter(Boolean);
  const items = loc.doc.items.filter((it) => {
    if (tags.length && !tags.every((t) => it.tags.includes(t))) return false;
    if (!search) return true;
    return [it.name, it.label || '', it.desc || '', ...it.tags].some((x) => String(x).toLowerCase().includes(search));
  });
  return {
    ...base(loc),
    title: loc.doc.title || '',
    summary: binaryAssetSummary(loc.doc),
    count: items.length,
    total: loc.doc.items.length,
    items: items.map((it) => itemBrief(kind, it)),
  };
}

export function renderList(d: Awaited<ReturnType<typeof list>>) {
  const lines = [`${d.entryTitle} · 字段「${d.fieldLabel}」· ${d.summary}`];
  if (!d.items.length) {
    lines.push(d.total ? '（筛选条件下没有匹配的资产）' : `（还没有资产：nx-sk ${d.kind} put --item <名称> --file @资产.${d.kind === 'rive' ? 'riv' : 'glb'}）`);
    return lines.join('\n');
  }
  for (const it of d.items) {
    const tags = it.tags.length ? ` · #${it.tags.join(' #')}` : '';
    const styles = it.styles.map((s) => `${s.name}${s.active ? '*' : ''}(${s.meta.filename || '空'})`).join(' ');
    lines.push(`  ${it.display}（${it.name}）  [${styles}]${tags}${it.desc ? `  — ${it.desc}` : ''}`);
  }
  return lines.join('\n');
}

/** 读元信息（默认不含 base64）；给了 --out 则把当前风格的原件写到磁盘。 */
export async function get(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  const out = {
    ...base(loc),
    title: loc.doc.title || '',
    summary: binaryAssetSummary(loc.doc),
    items: loc.doc.items.map((it) => itemBrief(kind, it)),
  };
  if (!String(ctx.item ?? '').trim()) return out;
  const item = requireItem(loc, ctx.item);
  const styleName = String(ctx.style || item.activeStyle || 'default').trim();
  const style = item.styles.find((s) => s.name === styleName) || binaryAssetStyleOf(item, item.activeStyle);
  if (!style) throw notFound(`风格不存在：${styleName}`);
  const ref = style.ref;
  if (ctx.out) {
    if (!ref?.dataBase64) throw badInput(`风格「${style.name}」还没有资产内容，无法导出`);
    // 直接在服务端落盘（与 file restore 同口径）：base64 解码成原件写到 --out，
    // 输出里只带路径与元信息，不让 MB 级 base64 刷过 stdout。
    const dst = resolvePath(String(ctx.out));
    try { writeFileSync(dst, Buffer.from(ref.dataBase64, 'base64')); }
    catch (e) { throw badInput(`写导出文件失败：${dst}（${(e as Error).message}）`); }
    return { ...out, item: itemBrief(kind, item), style: style.name, meta: assetRefMeta(ref), out: dst };
  }
  return {
    ...out,
    item: itemBrief(kind, item),
    style: style.name,
    meta: assetRefMeta(ref),
    history: style.history.map((h) => ({ id: h.id, at: h.at, meta: assetRefMeta(h.ref) })),
  };
}

export function renderGet(d: Awaited<ReturnType<typeof get>> & { meta?: { filename: string; size: number }; out?: string; item?: { display: string }; style?: string }) {
  if (d.out) return `已导出 ${d.meta?.filename || 'asset'} → ${d.out}`;
  if (!d.item) return `${d.entryTitle} · 字段「${d.fieldLabel}」· ${d.summary}`;
  const name = d.item.display;
  const meta = d.meta;
  return `${name} · ${d.style || ''} · ${meta?.filename || '空资产'}${meta?.size ? ` (${formatSize(meta.size)})` : ''}`;
}

/** 新增资产项（可带 --file / --code 一次写入首套风格）。 */
export async function add(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  const rawRef = ctx.file || ctx.code ? refFromCtx(ctx, kind) : undefined;
  const res = assetAddItem(loc.doc, {
    name: String(ctx.item ?? ''),
    label: ctx.label,
    desc: ctx.desc,
    style: ctx.style,
    tags: Array.isArray(ctx.tags) ? ctx.tags : String(ctx.tags ?? '').split(/[,，、;；]+/),
    ref: rawRef,
  }, kind);
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], item: itemBrief(kind, res.item!) };
}

export function renderAdd(d: Awaited<ReturnType<typeof add>>) {
  const tag = d.dryRun ? '（演练，未落盘）' : '';
  return `已新增资产「${d.item.display}」（${d.item.name}）${tag}`;
}

/** 替换资产引用（进编辑历史，最多留 5 条）。 */
export async function put(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetPutRef(loc.doc, { item: String(ctx.item), style: ctx.style, ref: refFromCtx(ctx, kind) }, kind);
  if (res.status === 'blocked' || res.status === 'notFound') blockedToError(res);
  if (!ctx['dry-run'] && res.status === 'ok') await writeBinaryAssetDoc(loc, res.doc!);
  return {
    ...base(loc),
    status: ctx['dry-run'] ? 'skipped' : res.status,
    dryRun: !!ctx['dry-run'],
    item: String(ctx.item),
    style: res.style?.name || '',
    meta: assetRefMeta(res.style?.ref || null),
    historyCount: res.historyCount || 0,
  };
}

export function renderPut(d: Awaited<ReturnType<typeof put>>) {
  const tag = d.dryRun ? '（演练，未落盘）' : d.status === 'skipped' ? '（无变化）' : '';
  return `资产「${d.item}」· 风格 ${d.style} → ${d.meta.filename || '空'} (${formatSize(d.meta.size)})，历史 ${d.historyCount} 条${tag}`;
}

/** 风格新增 / 切换 / 删除。 */
export async function addStyle(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetAddStyle(loc.doc, {
    item: String(ctx.item), style: String(ctx.style ?? ''), desc: ctx.desc, copyFrom: ctx['copy-from'],
  });
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], styles: res.styles || [] };
}

export async function switchStyle(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetSwitchStyle(loc.doc, { item: String(ctx.item), style: String(ctx.style ?? '') });
  if (res.status !== 'ok' && res.status !== 'skipped') blockedToError(res);
  if (!ctx['dry-run'] && res.status === 'ok') await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : res.status, dryRun: !!ctx['dry-run'], activeStyle: res.activeStyle || (res.status === 'skipped' ? String(ctx.style ?? '') : '') };
}

export async function rmStyle(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetRemoveStyle(loc.doc, { item: String(ctx.item), style: String(ctx.style ?? '') });
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], styles: res.styles || [] };
}

export function renderStyle(d: Awaited<ReturnType<typeof addStyle | typeof switchStyle | typeof rmStyle>>) {
  const tag = d.dryRun ? '（演练，未落盘）' : '';
  if ('activeStyle' in d) return `当前风格 → ${d.activeStyle}${tag}`;
  return `风格列表：${d.styles.join(', ')}${tag}`;
}

/** 编辑历史列表 / 回滚。 */
export async function historyList(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  const item = requireItem(loc, ctx.item);
  const style = item.styles.find((s) => s.name === String(ctx.style || item.activeStyle || '').trim()) || binaryAssetStyleOf(item, item.activeStyle);
  if (!style) throw notFound(`风格不存在：${ctx.style}`);
  return {
    ...base(loc),
    item: item.name,
    style: style.name,
    history: style.history.map((h) => ({ id: h.id, at: h.at, meta: assetRefMeta(h.ref) })),
  };
}

export function renderHistoryList(d: Awaited<ReturnType<typeof historyList>>) {
  if (!d.history.length) return `「${d.item}」· 风格 ${d.style} 暂无编辑历史（替换资产时自动入历史，最多 5 条）`;
  return [
    `「${d.item}」· 风格 ${d.style} · 最近 ${d.history.length} 条`,
    ...d.history.map((h) => `  ${h.id}  ${h.at}  ${h.meta.filename || '空'} (${formatSize(h.meta.size)})`),
  ].join('\n');
}

export async function historyRestore(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetRestoreHistory(loc.doc, { item: String(ctx.item), style: ctx.style, snapshot: String(ctx.snapshot ?? '') });
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], historyCount: res.historyCount || 0 };
}

export function renderHistoryRestore(d: Awaited<ReturnType<typeof historyRestore>>) {
  return `已回滚历史快照${d.dryRun ? '（演练，未落盘）' : ''}，当前历史 ${d.historyCount} 条`;
}

/** 改名 / 标签 / 描述 / 删除资产项。 */
export async function update(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetUpdateItem(loc.doc, {
    item: String(ctx.item), to: ctx.to, label: ctx.label, desc: ctx.desc, tags: ctx.tags,
  });
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], item: itemBrief(kind, res.item!) };
}

export function renderUpdate(d: Awaited<ReturnType<typeof update>>) {
  return `已更新资产「${d.item.display}」（${d.item.name}）${d.dryRun ? '（演练，未落盘）' : ''}`;
}

export async function rm(kind: BinaryAssetKind, ctx: BinaryAssetCtx = {}) {
  const loc = await locateBinaryAsset(kind, ctx.entry, ctx.field);
  requireItem(loc, ctx.item);
  const res = assetRemoveItem(loc.doc, String(ctx.item));
  if (res.status !== 'ok') blockedToError(res);
  if (!ctx['dry-run']) await writeBinaryAssetDoc(loc, res.doc!);
  return { ...base(loc), status: ctx['dry-run'] ? 'skipped' : 'ok', dryRun: !!ctx['dry-run'], item: String(ctx.item) };
}

export function renderRm(d: Awaited<ReturnType<typeof rm>>) {
  return `已删除资产「${d.item}」${d.dryRun ? '（演练，未落盘）' : ''}`;
}

export { assetCurrentMeta };
