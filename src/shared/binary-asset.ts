// rive / blender 两种二进制资产字段的**共用值模型**（零依赖，前后端共用）。
//
// 迁移自 nx-ft 的 rive / blender 资产域（src/core/assets/binary-ref.js）：
//   · 一个字段值 = 一份自描述 JSON（BinaryAssetDoc），装着若干「资产项」，
//     每项可并存多套「风格」（横向对比），每套风格持有单个 base64 资产引用。
//   · 与 svg-hub / html-hub 同一条值纪律：多资产 × 多风格 × 编辑历史都收进字段值，
//     导出 / 搬库 / 交给 agent 只传这一个字段，没有旁路文件。
//   · 差异只在允许的扩展名与预览方式：
//       rive    = .riv（面板在沙箱 iframe 里用 @rive-app/canvas 渲染）
//       blender = .glb（three.js GLTFLoader 真渲）/ .blend（仅存档与元信息，如实降级）
//
// 本文件只做形状归一、资产引用编解码与纯函数变更，不做 IO、不执行任何资产代码。
import type { FieldSubcommand } from './fields/types.ts';

export type BinaryAssetKind = 'rive' | 'blender';

export const BINARY_ASSET_SCHEMAS: Record<BinaryAssetKind, 'nx-sk/rive@1' | 'nx-sk/blender@1'> = {
  rive: 'nx-sk/rive@1',
  blender: 'nx-sk/blender@1',
};

export const BINARY_ASSET_META: Record<BinaryAssetKind, {
  label: string;
  noun: string;
  ext: string;
  accept: string;
  mime: string;
}> = {
  rive: {
    label: 'Rive 动画',
    noun: '动画',
    ext: '.riv',
    accept: '.riv',
    mime: 'application/x-riv',
  },
  blender: {
    label: 'Blender 建模',
    noun: '模型',
    ext: '.glb / .blend',
    accept: '.glb,.blend',
    mime: 'model/gltf-binary',
  },
};

/** base64 后的字符上限（≈ 12MB 原始字节，与 nx-ft 的 BINARY_DATA_MAX 同口径）。 */
export const BINARY_DATA_MAX = 16 * 1024 * 1024;
/** 编辑历史最多保留 5 条（与 hub 字段一致）。 */
export const BINARY_HISTORY_KEEP = 5;

const MAX_TEXT = 2_000;
const MAX_NAME = 80;
const MAX_TAGS = 12;

/** 资产引用：data 槽存这张 JSON，避免把原始二进制直接塞进文本字段。 */
export interface BinaryAssetRef {
  format: 'base64';
  filename: string;
  mime: string;
  size: number;
  dataBase64: string;
}

/** 一套风格：只留一个 data 槽 + 最近 5 条编辑历史。 */
export interface BinaryAssetStyle {
  name: string;
  desc?: string;
  ref: BinaryAssetRef | null;
  history: BinaryAssetHistoryEntry[];
  createdAt?: string;
  updatedAt?: string;
}

/** 一次保存的快照（改动前的资产引用）。 */
export interface BinaryAssetHistoryEntry {
  id: string;
  at: string;
  ref: BinaryAssetRef | null;
}

/** 一项资产（一个动画 / 一个模型），可并存多套风格。 */
export interface BinaryAssetItem {
  id: string;
  name: string;
  label?: string;
  desc?: string;
  tags: string[];
  activeStyle?: string;
  styles: BinaryAssetStyle[];
  updatedAt?: string;
}

/** 字段的完整值。 */
export interface BinaryAssetDoc {
  v: 1;
  schema: 'nx-sk/rive@1' | 'nx-sk/blender@1';
  title?: string;
  summary?: string;
  items: BinaryAssetItem[];
  updatedAt?: string;
}

export function isBinaryAssetKind(kind: unknown): kind is BinaryAssetKind {
  return kind === 'rive' || kind === 'blender';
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

/** 严格校验并归一一张资产引用；脏输入抛错（供写入路径与 CLI 用）。 */
export function parseAssetRef(raw: unknown, kind?: BinaryAssetKind): BinaryAssetRef {
  let o: Record<string, unknown>;
  if (typeof raw === 'string') {
    try { o = JSON.parse(raw); } catch { throw new Error('资产引用不是合法 JSON（应为 {format:"base64",filename,mime,size,dataBase64}）'); }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    o = raw as Record<string, unknown>;
  } else {
    throw new Error('资产引用不是合法 JSON（应为 {format:"base64",filename,mime,size,dataBase64}）');
  }
  if (!o || o.format !== 'base64' || typeof o.dataBase64 !== 'string') {
    throw new Error('资产引用缺少字段（需要 format:"base64" 与 dataBase64）');
  }
  if (o.dataBase64.length > BINARY_DATA_MAX) {
    throw new Error(`资产过大（base64 ${o.dataBase64.length} 字符，上限 ${BINARY_DATA_MAX}）`);
  }
  const filename = clip(o.filename, MAX_NAME).trim() || 'asset.bin';
  if (kind === 'rive' && !/\.riv$/i.test(filename)) {
    throw new Error(`rive 资产需要 .riv 文件，收到 ${filename}`);
  }
  const mime = clip(o.mime, MAX_TEXT).trim()
    || (kind === 'rive' ? BINARY_ASSET_META.rive.mime : /\.glb$/i.test(filename) ? 'model/gltf-binary' : 'application/octet-stream');
  const size = Number(o.size) || Math.floor(o.dataBase64.length * 3 / 4);
  return { format: 'base64', filename, mime, size, dataBase64: o.dataBase64 };
}

/** bytes → 资产引用 JSON 文本（与 nx-ft encodeBinaryRef 同口径）。 */
export function encodeAssetRef(base64: string, bytesLength: number, filename: string, mime: string): string {
  const base64Text = String(base64 || '');
  if (!base64Text || !bytesLength) throw new Error('资产内容为空');
  if (base64Text.length > BINARY_DATA_MAX) {
    throw new Error(`资产过大（${bytesLength} 字节，base64 后 ${base64Text.length} 字符，上限 ${BINARY_DATA_MAX}）`);
  }
  return JSON.stringify({
    format: 'base64',
    filename: String(filename || 'asset.bin'),
    mime: String(mime || 'application/octet-stream'),
    size: bytesLength,
    dataBase64: base64Text,
  });
}

/** 人读元信息（不含 dataBase64 本体，防止刷屏）。 */
export function assetRefMeta(ref: BinaryAssetRef | null): { filename: string; mime: string; size: number } {
  return {
    filename: ref?.filename || '',
    mime: ref?.mime || '',
    size: ref?.size || 0,
  };
}

function normalizeRef(raw: unknown, kind: BinaryAssetKind): BinaryAssetRef | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try { return parseAssetRef(raw, kind); } catch { return null; }
}

function normalizeHistoryEntry(raw: unknown, kind: BinaryAssetKind): BinaryAssetHistoryEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = clip(o.id, MAX_TEXT).trim();
  if (!id) return null;
  return {
    id,
    at: clip(o.at, MAX_TEXT).trim() || nowIso(),
    ref: normalizeRef(o.ref, kind),
  };
}

function normalizeStyle(raw: unknown, kind: BinaryAssetKind): BinaryAssetStyle | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = clip(o.name, MAX_NAME).trim();
  if (!name) return null;
  const history = (Array.isArray(o.history) ? o.history : [])
    .map((h) => normalizeHistoryEntry(h, kind))
    .filter((h): h is BinaryAssetHistoryEntry => !!h)
    .slice(0, BINARY_HISTORY_KEEP);
  const style: BinaryAssetStyle = {
    name,
    ref: normalizeRef(o.ref, kind),
    history,
  };
  const desc = clip(o.desc, MAX_TEXT).trim();
  if (desc) style.desc = desc;
  const createdAt = clip(o.createdAt, MAX_TEXT).trim();
  if (createdAt) style.createdAt = createdAt;
  const updatedAt = clip(o.updatedAt, MAX_TEXT).trim();
  if (updatedAt) style.updatedAt = updatedAt;
  return style;
}

function normalizeItem(raw: unknown, kind: BinaryAssetKind, seen: Set<string>): BinaryAssetItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = clip(o.name, MAX_NAME).trim();
  if (!name || seen.has(name)) return null;
  seen.add(name);
  const styles = (Array.isArray(o.styles) ? o.styles : [])
    .map((s) => normalizeStyle(s, kind))
    .filter((s): s is BinaryAssetStyle => !!s)
    .filter((s, i, arr) => arr.findIndex((x) => x.name === s.name) === i);
  if (!styles.length) return null;
  const item: BinaryAssetItem = {
    id: clip(o.id, MAX_TEXT).trim() || uid('a'),
    name,
    tags: normalizeTags(o.tags),
    styles,
    activeStyle: clip(o.activeStyle, MAX_NAME).trim() || styles[0].name,
  };
  if (!item.styles.some((s) => s.name === item.activeStyle)) item.activeStyle = styles[0].name;
  const label = clip(o.label, MAX_NAME).trim();
  if (label) item.label = label;
  const desc = clip(o.desc, MAX_TEXT).trim();
  if (desc) item.desc = desc;
  const updatedAt = clip(o.updatedAt, MAX_TEXT).trim();
  if (updatedAt) item.updatedAt = updatedAt;
  return item;
}

function emptyDoc(kind: BinaryAssetKind): BinaryAssetDoc {
  return { v: 1, schema: BINARY_ASSET_SCHEMAS[kind], items: [] };
}

/** 任意输入 → BinaryAssetDoc；空 / 坏输入给空文档（读侧不因坏值崩掉）。 */
export function parseBinaryAsset(raw: unknown, kind: BinaryAssetKind): BinaryAssetDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return emptyDoc(kind);
    try { value = JSON.parse(text); } catch { return emptyDoc(kind); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyDoc(kind);
  const o = value as Record<string, unknown>;
  if (o.schema && o.schema !== BINARY_ASSET_SCHEMAS[kind]) return emptyDoc(kind);
  const seen = new Set<string>();
  const items = (Array.isArray(o.items) ? o.items : [])
    .map((it) => normalizeItem(it, kind, seen))
    .filter((it): it is BinaryAssetItem => !!it);
  return {
    v: 1,
    schema: BINARY_ASSET_SCHEMAS[kind],
    title: clip(o.title, MAX_TEXT).trim(),
    summary: clip(o.summary, MAX_TEXT).trim(),
    items,
    updatedAt: clip(o.updatedAt, MAX_TEXT).trim(),
  };
}

/** 是否有可展示内容（空文档 coerce 成 null）。 */
export function binaryAssetHasContent(doc: BinaryAssetDoc): boolean {
  return doc.items.length > 0 || !!doc.title?.trim() || !!doc.summary?.trim();
}

/** 一行摘要（入口卡 / 列表计数用）。 */
export function binaryAssetSummary(doc: BinaryAssetDoc): string {
  const styles = doc.items.reduce((n, it) => n + it.styles.length, 0);
  return `${doc.items.length} 个${BINARY_ASSET_META[doc.schema === BINARY_ASSET_SCHEMAS.rive ? 'rive' : 'blender'].noun} · ${styles} 套风格`;
}

/** CLI / 模板的人读行：只给元信息，绝不打印 dataBase64。 */
export function formatBinaryAsset(doc: BinaryAssetDoc): string[] {
  const kind: BinaryAssetKind = doc.schema === BINARY_ASSET_SCHEMAS.rive ? 'rive' : 'blender';
  const lines = [`${BINARY_ASSET_META[kind].label}：${binaryAssetSummary(doc)}`];
  if (doc.title?.trim()) lines.push(doc.title.trim());
  if (doc.summary?.trim()) lines.push(doc.summary.trim());
  for (const it of doc.items) {
    const st = binaryAssetStyleOf(it, it.activeStyle) || it.styles[0];
    const meta = assetRefMeta(st.ref);
    lines.push(`${it.name}${meta.filename ? ` · ${meta.filename} (${formatSize(meta.size)})` : ' · 空资产'}`);
  }
  return lines;
}

export function formatSize(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function binaryAssetItemOf(doc: BinaryAssetDoc, name: string): BinaryAssetItem | undefined {
  return doc.items.find((it) => it.name === name);
}

export function binaryAssetStyleOf(item: BinaryAssetItem, name?: string): BinaryAssetStyle | undefined {
  return item.styles.find((s) => s.name === name) || item.styles.find((s) => s.name === item.activeStyle) || item.styles[0];
}

/** 两种二进制资产字段的 CLI 子命令清单（与 src/modules/rive / blender 的 action 对齐）。 */
export function binaryAssetSubcommands(): FieldSubcommand[] {
  return [
    { cli: 'rive list', summary: '列出 Rive 动画资产与风格' },
    { cli: 'rive get', summary: '读资产元信息或导出 .riv 文件' },
    { cli: 'rive put', summary: '替换资产（--file @.riv）并进编辑历史' },
    { cli: 'blender list', summary: '列出 Blender 模型资产与风格' },
    { cli: 'blender get', summary: '读模型元信息或导出 .glb / .blend 文件' },
    { cli: 'blender put', summary: '替换模型（--file @.glb|.blend）并进编辑历史' },
  ];
}
