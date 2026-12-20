// 内部资源检索与定位解析（任务 #18）。
//
// 两个只读出口，是 reference 引用字段与前端搜索面板的**共用后端**：
//   · searchResources：跨全部内部资源（条目/字段/附件）搜关键字；
//   · resolveLocator：给一个 locator 返回它指向资源的存在性与摘要。
//     找不到就 NOT_FOUND，不静默——「链接性」的前提是坏链能被看见。
//
// 密文边界：resolve 的字段值**默认打码**；`--reveal` 才解密出原文。
// v15：没有条目模板这个资源，也没有「模板字段」——字段定位一律是
// `nx-sk://field/<条目id>/<key>`。
import { existsSync } from 'node:fs';
import { loadStore, entryStructures, isDetachedField, type EntryFieldView } from '../../core/store.ts';
import { isSensitiveField } from '../../core/fields.ts';
import { parseLocator, formatLocator, locatorAliases, type LocatorParts } from '../../shared/locator.ts';
import { parseRefUrl } from '../../shared/ref.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { displaySensitive } from '../../core/sensitive.ts';
import { sensitiveViewer } from '../../core/vault.ts';
import { completeness } from '../../core/render.ts';
import { displayPath } from '../../core/paths.ts';
import { fileRecordAbs, fileLinks } from '../../core/attachments.ts';
import type { FieldDef } from '../../shared/fields/types.ts';

/** 检索命中的一项（面板分组与 CLI 共用这份形状）。 */
export interface ResourceHit {
  locator: string;
  kind: string;
  title: string;
  subtitle: string;
  entryId?: string;
  key?: string;
}

const hay = (...parts: unknown[]) => parts.map((p) => String(p ?? '')).join('\n').toLowerCase();
const match = (needle: string, ...parts: unknown[]) => hay(...parts).includes(needle);

export async function searchResources({ q, kind, scope }: { q?: unknown; kind?: string; scope?: string } = {}) {
  const store = await loadStore();
  const structures = entryStructures(store);
  const needle = String(q ?? '').trim().toLowerCase();
  const want = (k: string) => !kind || kind === k;
  // 旧名 scope=debug 仍收（老面板/脚本），新名 reference 与之一致（#124）。
  const referenceScope = scope === 'reference' || scope === 'debug';

  const items: ResourceHit[] = [];
  if (want('entry')) {
    for (const e of store.entries) {
      if (!needle || match(needle, e.title, (e.tags || []).join(' '))) {
        items.push({
          locator: formatLocator({ kind: 'entry', entryId: e.id }),
          kind: 'entry', title: e.title || '（无标题）', subtitle: e.desc || '条目',
          entryId: e.id,
        });
      }
    }
  }
  if (want('field')) {
    for (const e of store.entries) {
      for (const r of structures.get(e.id) || []) {
        if (r.kind === 'container' || isDetachedField(r)) continue;
        if (needle && !match(needle, r.key, r.label)) continue;
        const parts: LocatorParts = { kind: 'field', entryId: e.id, key: r.key };
        items.push({
          locator: formatLocator(parts),
          kind: 'field',
          title: String(r.label || r.key),
          subtitle: `条目 ${e.title || e.id}`,
          entryId: e.id,
          key: r.key,
        });
      }
    }
  }
  if (!referenceScope && want('file')) {
    for (const f of store.files) {
      if (!needle || match(needle, f.name, f.note, (f.tags || []).join(' '))) {
        items.push({
          locator: formatLocator({ kind: 'file', fileId: f.id }),
          kind: 'file', title: f.name, subtitle: `附件 ${f.ext || ''}`.trim(),
        });
      }
    }
  }
  return { count: items.length, q: String(q ?? ''), kind: kind || null, items };
}

/** resolve 的返回：kind + locator 原样 + exists + 各类型的摘要键。 */
export interface ResolveResult {
  locator: string;
  kind: string;
  exists: boolean;
  aliases: string[];
  [k: string]: unknown;
}

export async function resolveLocator(loc: unknown, { reveal = false }: { reveal?: boolean } = {}): Promise<ResolveResult> {
  const text = String(loc ?? '').trim();
  // #124：外部 URL（http/https/file）直接返回，不查库、不抛——引用的是资源位置，
  // 不是本库记录；面板 chip 据此渲染「链接」摘要，点击或复制由前端处理。
  const url = parseRefUrl(text);
  if (url) {
    return {
      locator: url.href, kind: 'url', exists: true, aliases: [],
      href: url.href, scheme: url.scheme,
    };
  }
  const parts = parseLocator(text);
  if (!parts) {
    throw badInput(
      `无法解析定位符: ${JSON.stringify(text)}。`
      + '写法: nx-sk://entry/<id> | nx-sk://field/<条目id>/<key> | nx-sk://file/<id> | http(s)://… | file://…',
    );
  }
  const locator = formatLocator(parts);
  const aliases = locatorAliases(parts);
  const store = await loadStore();
  const structures = entryStructures(store);

  if (parts.kind === 'entry') {
    const entry = store.entries.find((e) => e.id === parts.entryId);
    if (!entry) throw notFound(`条目不存在: ${parts.entryId}`);
    const c = completeness(entry, structures.get(entry.id));
    return {
      locator, kind: 'entry', exists: true, aliases,
      entryId: entry.id, title: entry.title,
      completeness: { filled: c.filled, total: c.total, ratio: c.ratio },
      updatedAt: entry.updatedAt,
    };
  }

  if (parts.kind === 'file') {
    const rec = store.files.find((f) => f.id === parts.fileId);
    if (!rec) throw notFound(`附件记录不存在: ${parts.fileId}`);
    return {
      locator, kind: 'file', exists: true, aliases,
      fileId: rec.id, title: rec.name, name: rec.name, ext: rec.ext, bytes: rec.bytes,
      path: displayPath(fileRecordAbs(rec)),
      physicalExists: existsSync(fileRecordAbs(rec)),
      ...fileLinks(rec),
    };
  }

  if (parts.kind !== 'field') {
    throw notFound(`定位符指向的资源已不存在（条目模板概念已删除）: ${locator}`);
  }

  const head = parts.entryId ?? '';
  const wanted = parts.key ?? '';
  const entry = store.entries.find((e) => e.id === head);
  if (!entry) throw notFound(`条目不存在: ${head}`);
  // v16：定位符里的 key 可以是系统哈希，也可以是**名称**（人不背哈希）。
  const ownRows = (structures.get(entry.id) || []).filter((r) => !isDetachedField(r));
  const row: EntryFieldView | undefined = ownRows.find((r) => r.key === wanted)
    || ownRows.find((r) => String(r.label ?? '') === wanted);
  if (!row) throw notFound(`条目 ${entry.id} 没有字段: ${wanted}`);
  const key = row.key;
  const def = row.spec as unknown as FieldDef;
  const rawValue = entry.values?.[key];
  const sensitive = def.sensitive === true || def.type === 'secret' || isSensitiveField({ fields: [def] }, key);
  let value: unknown = rawValue;
  if (sensitive && rawValue !== null && rawValue !== undefined) {
    let decrypt: ((blob: unknown) => string) | undefined;
    if (reveal) {
      const viewer = await sensitiveViewer([entry], structures);
      decrypt = viewer || undefined;
    }
    value = displaySensitive(rawValue, { mask: !reveal, decrypt });
  }
  return {
    locator, kind: 'field', exists: true, aliases,
    entryId: entry.id, key,
    title: String(def.label || key),
    def, value, sensitive, masked: sensitive && !reveal,
  };
}

/**
 * 批量解析（面板「内联数据板」的出口，任务 #21）：一次请求拿回所有绑定位置的实时值。
 */
export async function resolveBatch({ refs }: { refs?: unknown } = {}) {
  const list = Array.isArray(refs) ? refs : [];
  const items: Array<{ locator: string; ok: boolean; info?: ResolveResult; error?: string }> = [];
  for (const r of list) {
    const text = String(r ?? '').trim();
    if (!text) continue;
    try {
      items.push({ locator: text, ok: true, info: await resolveLocator(text) });
    } catch (e) {
      items.push({ locator: text, ok: false, error: (e as Error)?.message || String(e) });
    }
  }
  return { count: items.length, items };
}

// —— CLI 人读渲染 ——
const KIND_LABEL: Record<string, string> = { entry: '条目', field: '字段', file: '附件', url: '链接' };

export function renderResourceSearch(d: Awaited<ReturnType<typeof searchResources>>) {
  if (!d.count) return `没有命中「${d.q}」的内部资源（条目/字段/附件都搜过了）`;
  const lines = [`资源检索：${d.count} 项命中${d.q ? `（关键字「${d.q}」）` : ''}${d.kind ? ` · 只看 ${KIND_LABEL[d.kind] || d.kind}` : ''}`];
  for (const x of d.items.slice(0, 60)) {
    lines.push(`  [${KIND_LABEL[x.kind] || x.kind}] ${x.title}　${x.subtitle}\n      ${x.locator}`);
  }
  if (d.count > 60) lines.push(`  …另有 ${d.count - 60} 项`);
  lines.push('', '看内容: nx-sk resource resolve <定位符>　（字段值默认打码，--reveal 出原文）');
  return lines.join('\n');
}

export function renderResourceResolve(d: ResolveResult) {
  const lines = [`[${KIND_LABEL[String(d.kind)] || String(d.kind)}] ${d.exists ? '存在' : '不存在'} · ${d.locator}`];
  if (d.aliases?.length) lines.push(`  等价旧写法: ${d.aliases.join('　')}`);
  if (d.kind === 'entry') lines.push(`  条目 ${d.entryId}「${d.title}」· 完整度 ${(d.completeness as { ratio?: number })?.ratio ?? '?'}%`);
  if (d.kind === 'file') lines.push(`  附件 ${d.fileId}「${d.name}」· ${d.bytes} 字节\n  路径: ${d.path}　物理文件: ${d.physicalExists ? '在' : '已丢失'}`);
  if (d.kind === 'field') {
    const def = d.def as FieldDef;
    lines.push(`  字段 ${d.key}（${def?.type || 'text'}）· 条目 ${d.entryId}`);
    if (d.value !== null && d.value !== undefined) {
      lines.push(`  值${d.masked ? '（打码；--reveal 看原文）' : ''}: ${typeof d.value === 'object' ? JSON.stringify(d.value) : String(d.value)}`);
    }
  }
  if (d.kind === 'url') {
    lines.push(`  外部链接 ${String(d.scheme || '')} · ${String(d.href || '')}`);
    lines.push('  仅引用资源位置，不持有原始文件（不查库）');
  }
  return lines.join('\n');
}