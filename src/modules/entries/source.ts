import { entryStructures, loadStore, mutateStore, upsertEntryFields, type EntryFieldView, type Store, type StoreEntry } from '../../core/store.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { SOURCE_FIELD } from '../../core/fields.ts';
import { nowIso } from '../../core/ids.ts';
import * as att from '../../core/attachments.ts';
import { mdImageIds, rewriteMdImages } from '../../core/fields/md/images.ts';
import { displayPath } from '../../core/paths.ts';
import { normalizeSourceItem, normalizeSourceItems, resolveSourceConflicts, sourceItemTimeLabel } from '../../core/fields/source/normalize.ts';
import {
  COMMAND_STATUS_LABEL, FILE_STATUS_LABEL, commandAckAt, commandResult, commandStatus,
  fileStatus, isFileItem, isTaskItem, removeBagItem, taskFiles,
} from '../../shared/fields/source/command.ts';
import { ackOf } from './source-commands.ts';
import type { FieldDef, SourceItem } from '../../shared/fields/types.ts';
import { resolveEntry } from './shared.ts';

// —— 原始资料袋（source 字段）——
//
// 袋是**乱入区**：先原样收下杂乱资料，之后由 agent 或人按条目字段结构整理。
// 命令族：source list / get / add / update / remove / ensure。

function rowsOfEntry(store: Awaited<ReturnType<typeof loadStore>>, entryId: string): EntryFieldView[] {
  return entryStructures(store).get(entryId) || [];
}

function hasSourceField(store: Awaited<ReturnType<typeof loadStore>>, entryId: string): boolean {
  return rowsOfEntry(store, entryId).some((r) => r.key === SOURCE_FIELD.key && r.kind !== 'container');
}

/** 某条目的袋内容（原始形状）。v16：袋的 key 是固定哈希常量，不再是字面量 'source'。 */
function sourceItemsOf(entry: StoreEntry | null | undefined): SourceItem[] {
  return normalizeSourceItems(entry?.values?.[SOURCE_FIELD.key]) || [];
}

/** 袋里引用的附件解析（名字 / 物理路径 / 链接）——否则只剩一串 f_xxx。 */
function sourceFiles(store: Store, items: SourceItem[]): Record<string, { id: string; name: string; ext: string; isImage: boolean; path: string; url: string; downloadUrl: string }> {
  const files: Record<string, { id: string; name: string; ext: string; isImage: boolean; path: string; url: string; downloadUrl: string }> = {};
  const put = (id: string | undefined) => {
    if (!id || files[id]) return;
    const rec = att.findFileRecord(store, id);
    if (!rec) return;
    const links = att.fileLinks(rec);
    files[id] = {
      id: rec.id, name: rec.name, ext: rec.ext, isImage: att.isImageExt(rec.ext),
      path: displayPath(att.fileRecordAbs(rec)), url: links.url, downloadUrl: links.downloadUrl,
    };
  };
  for (const item of items) {
    if (item.kind === 'file' && item.fileId) put(item.fileId);
    else if (item.kind === 'task' && item.text) for (const id of mdImageIds(item.text)) put(id);
  }
  return files;
}

/** source list：各条目的袋子概况（只列有 source 字段的条目）。 */
export async function listSource() {
  const store = await loadStore();
  const out = [];
  for (const e of store.entries) {
    if (!hasSourceField(store, e.id)) continue;
    const items = sourceItemsOf(e);
    out.push({
      entryId: e.id,
      entryTitle: e.title,
      hasField: true,
      items: items.length,
      filled: items.length ? 1 : 0,
    });
  }
  return { count: out.length, entries: out };
}

/** source get：某条目的袋明细。 */
export async function getSource(ref: unknown) {
  const store = await loadStore();
  const entry = resolveEntry(store, ref);
  const items = sourceItemsOf(entry);
  return {
    id: entry.id,
    title: entry.title,
    hasField: hasSourceField(store, entry.id),
    count: items.length,
    current: items.filter((x) => !x.superseded).length,
    superseded: items.filter((x) => x.superseded).length,
    items,
    files: sourceFiles(store, items),
    updatedAt: entry.updatedAt,
  };
}

/** source add：往袋里加一条——任务（--text）或附件（--file）；两者入袋都返回回执 ack。 */
export async function addSourceItem(ref: unknown, { text, file, name, note, mapped, at, supersedes, 'dry-run': dryRun }: {
  text?: unknown;
  file?: string;
  url?: string;
  name?: string;
  note?: string;
  mapped?: unknown;
  at?: string;
  supersedes?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  if (!hasSourceField(store, target.id)) {
    throw badInput(`条目「${target.title || target.id}」没有「原始资料」字段（source）——先跑 nx-sk source ensure 补上`);
  }
  const items = sourceItemsOf(target);
  let item = null;
  const extra: { note?: string; mapped?: unknown; at?: string; supersedes?: unknown } = { note, mapped, at };
  if (supersedes) extra.supersedes = Array.isArray(supersedes) ? supersedes : [supersedes];
  if (file) {
    const outcome = await att.importLocalFile(store, { path: file, copy: true, category: 'other' });
    // 任务 #192：附件入袋也记 ack（ackAt）与状态（pending 已收下）。
    item = normalizeSourceItem({
      kind: 'file', fileId: outcome.record!.id, name: name || outcome.record!.name,
      ackAt: nowIso(), status: 'pending', ...extra,
    });
    if (!dryRun && !outcome.duplicate) await mutateStore((s) => { s.files.push(outcome.record!); });
  } else if (text !== undefined && text !== null && String(text).trim() !== '') {
    // 任务 #192：source 只有两种类型——任务（task）与附件（file）；文字一律进任务（草稿区）。
    item = normalizeSourceItem({ kind: 'task', text, name, ...extra });
  } else {
    throw badInput('要给一条资料：--text <任务> | --file <本机附件路径>（source 只有任务 / 附件两种）');
  }
  if (!item) throw badInput('这条资料是空的，没东西可加');
  if (isTaskItem(item)) {
    // 任务 #117 / #192：输入即任务 → 入袋即待领取，并记回执时间（输入方拿到 ack）。
    item.status = 'pending';
    item.ackAt = commandAckAt(item) || nowIso();
  } else if (isFileItem(item)) {
    item.ackAt = commandAckAt(item) || nowIso();
    if (!item.status) item.status = 'pending';
  }
  const ack = ackOf(target, { key: SOURCE_FIELD.key, label: SOURCE_FIELD.label }, item);
  const next = resolveSourceConflicts([...items, item]);
  if (dryRun) return { status: 'skipped', dryRun: true, wouldAdd: item, count: next.length, ack };
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === target.id)!;
    e.values[SOURCE_FIELD.key] = next;
    e.updatedAt = nowIso();
  });
  return {
    status: 'ok', added: item, count: next.length, current: next.filter((x) => !x.superseded).length,
    id: target.id, title: target.title, ack,
  };
}

/**
 * source update：改袋里某一条的**元信息**（名字 / 备注 / 整理去向）。
 */
export async function updateSourceItem(ref: unknown, { id, name, note, mapped, at, superseded, 'dry-run': dryRun }: {
  id?: unknown;
  name?: unknown;
  note?: unknown;
  mapped?: unknown;
  at?: unknown;
  superseded?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  const items = sourceItemsOf(target);
  const key = String(id || '').trim();
  const idx = items.findIndex((x) => x.id === key);
  if (idx < 0) throw notFound(`袋里没有这条资料: ${key}`);
  const item = { ...items[idx] };
  if (name !== undefined) item.name = String(name);
  if (note !== undefined) item.note = String(note);
  if (at !== undefined) item.at = String(at);
  if (superseded !== undefined) {
    if (superseded === true) item.superseded = true;
    else delete item.superseded;
  }
  if (mapped !== undefined) {
    const list = Array.isArray(mapped) ? mapped : String(mapped).split(/[,，、]+/);
    const keys = list.map((x) => String(x).trim()).filter(Boolean);
    if (keys.length) item.mapped = keys;
    else delete item.mapped;
  }
  const next = resolveSourceConflicts([...items.slice(0, idx), item, ...items.slice(idx + 1)]);
  if (dryRun) return { status: 'skipped', dryRun: true, wouldChange: item };
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === target.id)!;
    e.values[SOURCE_FIELD.key] = next;
    e.updatedAt = nowIso();
  });
  return { status: 'ok', updated: item, count: next.length, id: target.id, title: target.title };
}

/** source remove：从袋里删掉一条。 */
export async function removeSourceItem(ref: unknown, { id, 'dry-run': dryRun }: { id?: unknown; 'dry-run'?: boolean } = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  const items = sourceItemsOf(target);
  const key = String(id || '').trim();
  const idx = items.findIndex((x) => x.id === key);
  if (idx < 0) {
    const hint = items.length ? `袋里有 ${items.length} 条，用 nx-sk source get ${target.id} 看 id` : '袋是空的';
    throw notFound(`袋里没有这条资料: ${key}（${hint}）`);
  }
  const gone = items[idx];
  const next = removeBagItem(items, key);
  if (dryRun) return { status: 'skipped', dryRun: true, wouldRemove: gone };
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === target.id)!;
    e.values[SOURCE_FIELD.key] = next.length ? next : null;
    e.updatedAt = nowIso();
  });
  return { status: 'ok', removed: gone, count: next.length, id: target.id, title: target.title };
}

/**
 * source ensure：给所有缺「原始资料」字段的条目补上（v15：结构长在条目上）。
 */
export async function ensureSourceFields({ 'dry-run': dryRun }: { 'dry-run'?: boolean } = {}) {
  const store = await loadStore();
  const added: string[] = [];
  const skipped: Array<{ id: string; title: string; why: string }> = [];
  for (const e of store.entries) {
    if (hasSourceField(store, e.id)) { skipped.push({ id: e.id, title: e.title, why: '已有' }); continue; }
    added.push(e.id);
  }
  if (dryRun) return { status: 'skipped', dryRun: true, wouldAdd: added, skipped };
  if (!added.length) return { status: 'ok', added: [], skipped, count: 0 };
  for (const id of added) {
    await upsertEntryFields(id, [SOURCE_FIELD as unknown as FieldDef]);
  }
  return { status: 'ok', added, skipped, count: added.length };
}

// —— CLI 人读渲染（原始资料） ——

export function renderSourceList(d: Awaited<ReturnType<typeof listSource>>) {
  const lines = [`原始资料袋 · ${d.count} 个条目带 source 字段`];
  for (const s of d.entries) {
    lines.push(`  ${s.entryTitle.padEnd(18)}${s.entryId}　${s.items} 条资料`);
  }
  lines.push('', '看某个条目的袋: nx-sk source get <条目id>　　加一条: nx-sk source add <条目id> --text "…"');
  return lines.join('\n');
}

export function renderSourceGet(d: Awaited<ReturnType<typeof getSource>>) {
  const lines = [`${d.title || d.id}（${d.id}）· 原始资料 ${d.count} 条`
    + (d.superseded ? `（当前 ${d.current} 条，另有 ${d.superseded} 条被更新的取代、留痕可查）` : '')];
  if (!d.count) {
    lines.push('  （袋子是空的）');
    lines.push('', `加一条: nx-sk source add ${d.id} --text "随手记的一句"`);
    return lines.join('\n');
  }
  for (const item of d.items) {
    const when = sourceItemTimeLabel(item);
    const mapped = item.mapped?.length ? `　→ 已整理到 ${item.mapped.join('、')}` : '';
    if (isTaskItem(item)) {
      const ack = commandAckAt(item);
      const res = commandResult(item);
      const files = taskFiles(item);
      lines.push(`  ${item.id}　[任务·${COMMAND_STATUS_LABEL[commandStatus(item)]}] ${item.name}${when ? `　${when}` : ''}`
        + `${ack ? `　入袋 ${sourceItemTimeLabel({ addedAt: ack } as SourceItem)}` : ''}`
        + `${files.length ? `　附件 ${files.length} 个` : ''}${mapped}${res ? `\n      → ${res.split('\n')[0]}` : ''}`);
      const text = rewriteMdImages(item.text, (id) => d.files?.[id] || null);
      for (const line of String(text).split('\n')) lines.push(`      ${line}`);
      if (files.length) lines.push(`      携带附件: ${files.join('、')}`);
      if (item.note) lines.push(`      备注: ${item.note}`);
      continue;
    }
    const old = item.superseded ? '　[已被取代，留痕]' : '';
    const fst = `·${FILE_STATUS_LABEL[fileStatus(item)]}`;
    const ack = item.ackAt ? `　入袋 ${sourceItemTimeLabel({ addedAt: item.ackAt } as SourceItem)}` : '';
    lines.push(`  ${item.id}　[附件${fst}] ${item.name}${when ? `　${when}` : ''}${ack}${old}${mapped}`);
    const f = item.fileId ? d.files?.[item.fileId] : undefined;
    lines.push(`      ${f ? `${f.name}　${f.path}` : `附件 ${item.fileId}（库里已不存在）`}`);
    if (item.note) lines.push(`      备注: ${item.note}`);
  }
  lines.push('', `整理成结构化字段: nx-sk entry update ${d.id} --data @整理.json`);
  return lines.join('\n');
}

/** renderSourceChange 的入参：source add/update/remove/ensure 的结果共用的读侧形状。 */
interface SourceChangeView {
  status?: string;
  wouldAdd?: unknown;
  wouldChange?: unknown;
  wouldRemove?: unknown;
  added?: unknown;
  removed?: SourceItem | null;
  count?: number;
  /** 命令条目的入袋回执（任务 #117）。 */
  ack?: { locate?: string; mark?: string } | null;
}

export function renderSourceChange(d: SourceChangeView) {
  if (d.status === 'skipped') {
    if (Array.isArray(d.wouldAdd)) {
      return d.wouldAdd.length
        ? `试运行（未落盘）：将给 ${d.wouldAdd.length} 个条目补上「原始资料」字段：${d.wouldAdd.join('、')}`
        : '试运行（未落盘）：所有条目都已有「原始资料」字段，无需补';
    }
    if (d.wouldAdd) return `试运行（未落盘）：将加入一条资料 [${(d.wouldAdd as SourceItem).kind}] ${(d.wouldAdd as SourceItem).name}`;
    if (d.wouldRemove) return `试运行（未落盘）：将移除 ${(d.wouldRemove as SourceItem).id}（${(d.wouldRemove as SourceItem).name}）`;
    return `试运行（未落盘）：${JSON.stringify(d.wouldAdd || d.wouldRemove || {})}`;
  }
  if (d.removed) return `已从资料袋移除 ${d.removed.id}（${d.removed.name}）· 袋里还剩 ${d.count} 条`;
  if (d.added && !Array.isArray(d.added)) {
    const ack = d.ack?.locate ? `\n  回执：${d.ack.locate}${d.ack.mark ? `\n  完成后回写：${d.ack.mark}` : ''}` : '';
    return `已加入资料 [${(d.added as SourceItem).kind}] ${(d.added as SourceItem).name} · 袋里共 ${d.count} 条${ack}`;
  }
  if (Array.isArray(d.added)) {
    return d.added.length
      ? `已给 ${d.added.length} 个条目补上「原始资料」字段：${d.added.join('、')}`
      : '所有条目都已有「原始资料」字段，无需补';
  }
  return '没有改动';
}