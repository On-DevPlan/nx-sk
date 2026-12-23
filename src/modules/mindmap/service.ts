// mindmap 模块：把「思维导图」做成**两端同源**的能力。
//
// 四个 action 分工（都只动值，不动结构；字段本身用 entry block-add / add-field 建）：
//   · mindmap.get    —— 读整张导图 + 规模摘要（AI 的主入口）；
//   · mindmap.set    —— 整份写回（JSON，AI 一次改完写回同一份值）；
//   · mindmap.import —— 从 Markdown 大纲导入（模型生成的大纲 → 节点树）；
//   · mindmap.export —— 导出成 Markdown 大纲（给别人 / 下一个模型 / 存档）。
//
// 画布（Mind Elixir）在 web 的 Peek 子页里；Markdown 互转是 shared 的纯函数，
// 所以 CLI / AI 与面板读到、写出的形状是同一份。
// 模块之间不许互相 import，这里只用 core 的通用能力（loadStore / mutateStore / 字段行为）。
import { badInput, notFound } from '../../core/errors.ts';
import { loadStore, entryStructures, mutateStore } from '../../core/store.ts';
import { resolveEntryOr } from '../../core/default-entry.ts';
import { isContainerDef } from '../../shared/defTree.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import {
  formatMindMap, markdownToMindMap, mindMapDepth, mindMapHasContent,
  mindMapNodeCount, mindMapSummary, mindMapTitle, mindMapToMarkdown, parseMindMap,
} from '../../shared/fields/mindmap/index.ts';
import type { FieldDef, MindMapDoc } from '../../shared/fields/types.ts';

/** 一张导图 + 它住在哪（条目 + 字段）。 */
interface Located {
  entryId: string;
  entryTitle: string;
  fieldKey: string;
  fieldLabel: string;
  def: FieldDef;
  doc: MindMapDoc;
}

/**
 * 在条目自身的结构行里找字段（key 精确优先，其次名称）。
 * 与 dbdesign / quick 模块同一口径：不 import entries，只读 core 的结构行。
 */
function findFieldDef(rows: Array<{ key: string; label: string; kind: string; spec: unknown }>, rawKey: unknown): FieldDef | null {
  const key = String(rawKey ?? '').trim();
  if (!key) return null;
  const byKey = rows.filter((r) => r.key === key);
  const pool = byKey.length ? byKey : rows.filter((r) => String(r.label ?? '') === key);
  if (pool.length > 1) {
    throw badInput(`字段定位「${key}」在条目结构里有 ${pool.length} 行命中，请用字段 id 精确指定`);
  }
  const row = pool[0];
  if (!row || row.kind === 'container') return null;
  const def = row.spec as unknown as FieldDef;
  return def && !isContainerDef(def) ? def : null;
}

async function locate(entry: unknown, field: unknown): Promise<Located> {
  const fieldName = String(field ?? '').trim();
  if (!fieldName) throw badInput('要指定字段：--field <字段 id 或名称>（mindmap 值住在某个条目字段里）');
  const store = await loadStore();
  const target = resolveEntryOr(store, entry);
  const rows = entryStructures(store).get(target.id) || [];
  const def = findFieldDef(rows, fieldName);
  if (!def) {
    const names = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => String((r.spec as { label?: string } | null)?.label || r.key))
      .join('、') || '（没有字段）';
    throw notFound(`条目「${target.title || target.id}」没有字段「${fieldName}」——现有：${names}`);
  }
  if (def.type !== 'mindmap') {
    throw badInput(`字段「${def.label}」是 ${def.type}，不是 mindmap（思维导图）——先用 entry block-add --type mindmap 建一个`);
  }
  const raw = target.values[def.key];
  return {
    entryId: target.id,
    entryTitle: target.title,
    fieldKey: def.key,
    fieldLabel: String(def.label || def.key),
    def,
    doc: parseMindMap(raw),
  };
}

async function writeDoc(loc: Located, doc: MindMapDoc): Promise<void> {
  const def = { ...loc.def, key: loc.fieldKey, label: loc.fieldLabel, type: 'mindmap' } as FieldDef;
  const value = behaviorOf('mindmap').coerce(def, doc);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
}

function brief(loc: Located, doc: MindMapDoc) {
  return {
    entry: loc.entryId,
    entryTitle: loc.entryTitle,
    field: loc.fieldKey,
    fieldLabel: loc.fieldLabel,
    title: mindMapTitle(doc, loc.fieldLabel),
    nodeCount: mindMapNodeCount(doc),
    depth: mindMapDepth(doc),
    summary: mindMapSummary(doc),
  };
}

/** 读：整张导图 + 规模摘要。 */
export async function getMap(ctx: { entry?: string; field?: string } = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  return { ...brief(loc, loc.doc), doc: loc.doc };
}

export function renderGet(d: Awaited<ReturnType<typeof getMap>>) {
  const lines = [`${d.entryTitle} · 字段「${d.fieldLabel}」`];
  const body = formatMindMap(d.doc);
  if (body.length) lines.push(...body);
  else lines.push('（还没有内容）');
  return lines.join('\n');
}

function validateJsonString(data: unknown): void {
  if (typeof data !== 'string') return;
  const text = data.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return;
  try { JSON.parse(text); } catch (e) {
    throw badInput(`--data 不是合法 JSON：${(e as Error).message}`);
  }
}

/** 写：整份替换（JSON；先过字段行为 coerce，与 entry update 同一条形状）。 */
export async function setMap(ctx: {
  entry?: string; field?: string; data?: unknown; 'dry-run'?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  if (ctx.data === undefined || ctx.data === null || ctx.data === '') {
    throw badInput('缺少 --data（整份思维导图 JSON，或 @map.json）');
  }
  validateJsonString(ctx.data);
  const incoming = parseMindMap(ctx.data);
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey,
      wouldSet: { nodeCount: mindMapNodeCount(incoming), depth: mindMapDepth(incoming), title: mindMapTitle(incoming, loc.fieldLabel) },
    };
  }
  await writeDoc(loc, incoming);
  const after = await getMap({ entry: loc.entryId, field: loc.fieldKey });
  return { status: 'ok', ...brief(loc, after.doc) };
}

export function renderSet(d: Awaited<ReturnType<typeof setMap>>) {
  if ((d as { dryRun?: boolean }).dryRun) {
    const w = (d as unknown as { wouldSet: { nodeCount: number; depth: number; title: string } }).wouldSet;
    return `试运行（未落盘）：将写入思维导图「${w.title}」（${w.nodeCount} 个节点 · ${w.depth} 层）`;
  }
  const ok = d as { summary: string; title: string };
  return `已写入思维导图「${ok.title}」：${ok.summary}`;
}

/** 从 Markdown 大纲导入（替换整张导图；标题 / 根主题自动取）。 */
export async function importMarkdown(ctx: {
  entry?: string; field?: string; markdown?: string; title?: string; 'dry-run'?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  const md = String(ctx.markdown ?? '');
  if (!md.trim()) throw badInput('缺少 --markdown（Markdown 大纲：# 标题 + - 缩进列表；可 @outline.md）');
  const doc = markdownToMindMap(md, ctx.title || undefined);
  if (!mindMapHasContent(doc)) throw badInput('没有解析出任何节点：请检查 Markdown 大纲（至少一行标题或列表项）');
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey,
      wouldImport: { nodeCount: mindMapNodeCount(doc), depth: mindMapDepth(doc), title: mindMapTitle(doc, loc.fieldLabel) },
    };
  }
  await writeDoc(loc, doc);
  const after = await getMap({ entry: loc.entryId, field: loc.fieldKey });
  return { status: 'ok', ...brief(loc, after.doc) };
}

export function renderImport(d: Awaited<ReturnType<typeof importMarkdown>>) {
  if ((d as { dryRun?: boolean }).dryRun) {
    const w = (d as unknown as { wouldImport: { nodeCount: number; depth: number; title: string } }).wouldImport;
    return `试运行（未落盘）：将从 Markdown 导入 ${w.nodeCount} 个节点 · ${w.depth} 层（根「${w.title}」）`;
  }
  const ok = d as { summary: string; title: string };
  return `已从 Markdown 导入思维导图「${ok.title}」：${ok.summary}`;
}

/** 导出：Markdown 大纲（根 = 一级标题，后代 = 缩进列表）。 */
export async function exportMarkdown(ctx: { entry?: string; field?: string } = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  return { ...brief(loc, loc.doc), markdown: mindMapToMarkdown(loc.doc) };
}

export function renderExport(d: Awaited<ReturnType<typeof exportMarkdown>>) {
  return d.markdown.trimEnd();
}
