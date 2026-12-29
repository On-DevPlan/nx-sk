// 原始资料（source）里的**命令条目**（任务 #114 / #117）：命令任务队列的读写口。
//
// 用户的用法：「把结构的命令放在 source 里，让 AI 触发、领取 source 字段，
// 就能完成一个条目的搭建」。一条命令 = 一个任务，生命周期对齐 nx-kv 的任务管理：
//
//   草稿 draft → 待领取 pending → 已执行 done / 执行失败 failed → 已删除 deleted（软删）
//
// 四条契约：
//   1. **入袋有回执（ack）**：输入一条命令就返回 ack（条目 / 字段 / 资料 id /
//      下一步回写命令），面板与 CLI 走同一份形状；命令条上记 `ackAt`。
//   2. **快速查队列**：`nx-sk task list` 跨条目列出还需要完成的命令，
//      `--prompt` 直接给出可粘贴给外部 AI 的提示词（含条目定位信息）。
//   3. **原文不改、结果单记**：text 一个字都不改，status / result / executedAt /
//      deletedAt / ackAt 各自落字段。
//   4. **历史可查**：`nx-sk task history <条目>` 按字段历史版本还原每条任务的
//      提交与状态变化，并给出完成进度（面板的 Peek「历史」读同一份）。
import { badInput, notFound } from '../../core/errors.ts';
import { newId } from '../../core/ids.ts';
import * as att from '../../core/attachments.ts';
import {
  entryStructures, fieldHistoryOf, loadStore, mutateStore, type EntryFieldView, type StoreEntry,
} from '../../core/store.ts';
import { isSourceKey } from '../../core/fields/source/builtin.ts';
import { normalizeSourceItems } from '../../core/fields/source/normalize.ts';
import { expandEntryMentions, expandSourceMentions } from '../../core/fields/source/mentions.ts';
import { getEntry, updateEntry } from './crud.ts';
import { resolveEntry } from './shared.ts';
import {
  COMMAND_STATUSES, COMMAND_STATUS_LABEL, FILE_STATUS_LABEL, applyTaskPatch, canTransition, commandAckAt,
  commandResult, commandStatus, commandText, fileStatus, isCommandItem, isCommandStatus, isFileItem, isTaskItem,
  makeCommandItem, makeFileItem, normalizeCommandInput, taskFiles, taskTitleOf,
} from '../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../shared/fields/source/command.ts';
import type { SourceItem } from '../../shared/fields/types.ts';

/** 一条命令的人读/机读视图（CLI --json 与 render 共用）。 */
export interface SourceCommandView {
  id: string;
  kind: 'task';
  status: SourceCommandStatus;
  statusLabel: string;
  command: string;
  text: string;
  result: string;
  ackAt: string;
  executedAt: string;
  deletedAt: string;
  addedAt: string;
  /** 任务携带的附件条目 id（source 里 kind:'file' 的条目）。 */
  files: string[];
}

/** 条目在队列里的定位信息（提示词与历史都用它）。 */
export interface CommandEntryLocator {
  id: string;
  title: string;
  desc: string;
}

/**
 * 入袋回执（ack）：输入一条命令后原样返回给输入方。
 *
 * 为什么不是一句「ok」：命令是**异步任务**——输入方（人 / 外部 AI / 面板）
 * 需要拿到定位与回写命令，才可能隔一段时间回来把状态勾掉。
 */
export interface CommandAck {
  received: true;
  at: string;
  entry: CommandEntryLocator;
  field: { key: string; label: string };
  item: {
    id: string;
    /** task = 任务；file = 附件（附件同样有入袋回执 ack 与状态）。 */
    kind: 'task' | 'file';
    status: SourceCommandStatus;
    statusLabel: string;
    /** 任务携带的附件条目 id（task 且有附件时）。 */
    files?: string[];
  };
  /** 一条能唯一指回「哪个条目的哪个袋里的哪条命令」的定位串。 */
  locate: string;
  /** 执行完之后原样敲这条回写（--result 换成实际结果）。 */
  mark: string;
  /** 面板 / AI 侧可直接展示的一句话。 */
  message: string;
}

function viewOf(item: SourceItem, expandText?: (text: string) => string): SourceCommandView {
  const st = commandStatus(item);
  // 任务 #200：领取任务时把正文里的 file 字段提及（@[标签](nx-sk://field/…)）转成
  // 带短介绍的纯文本；落盘的原文（item.text）不动。
  const text = expandText ? expandText(String(item.text || '')) : String(item.text || '');
  const command = text.startsWith('nx-sk ') ? text.slice('nx-sk '.length).trim() : text.trim();
  return {
    id: String(item.id || ''),
    kind: 'task',
    status: st,
    statusLabel: COMMAND_STATUS_LABEL[st],
    command,
    text,
    result: commandResult(item),
    ackAt: commandAckAt(item),
    executedAt: String(item.executedAt || ''),
    deletedAt: String(item.deletedAt || ''),
    addedAt: String(item.addedAt || ''),
    files: taskFiles(item),
  };
}

function locatorOf(entry: StoreEntry | { id: string; title?: unknown; desc?: unknown }): CommandEntryLocator {
  return {
    id: String(entry.id || ''),
    title: String(entry.title || ''),
    desc: String((entry as { desc?: unknown }).desc || ''),
  };
}

/** 回写命令（plumbing 只写这一处；提示词与 ack 都引用它）。 */
export function markCommandOf(entryId: string, itemId: string, status: SourceCommandStatus = 'done'): string {
  return `nx-sk task mark ${entryId} ${itemId} --status ${status} --result "<结果>"`;
}

/** 造一份 ack（入袋回执 / 回写回执共用）：任务与附件都有 ack。 */
export function ackOf(
  entry: StoreEntry | { id: string; title?: unknown; desc?: unknown },
  field: { key: string; label?: unknown },
  item: SourceItem,
): CommandAck {
  const loc = locatorOf(entry);
  const isFile = isFileItem(item);
  const st: SourceCommandStatus = isFile ? fileStatus(item) : commandStatus(item);
  const stLabel = isFile ? FILE_STATUS_LABEL[fileStatus(item)] : COMMAND_STATUS_LABEL[commandStatus(item)];
  const itemId = String(item.id || '');
  const files = isFile ? [] : taskFiles(item);
  const key = String(field.key || '');
  return {
    received: true,
    at: commandAckAt(item) || new Date().toISOString(),
    entry: loc,
    field: { key, label: String(field.label || '原始资料') },
    item: { id: itemId, kind: isFile ? 'file' : 'task', status: st, statusLabel: stLabel, ...(files.length ? { files } : {}) },
    locate: `entry:${loc.id}/source:${key}/item:${itemId}`,
    mark: isFile ? `nx-sk source update ${loc.id} --id ${itemId} --mapped <字段key>` : markCommandOf(loc.id, itemId),
    message: isFile
      ? `已入袋（${loc.title || loc.id} · 附件 ${itemId}）· ${stLabel}`
      : `已入袋（${loc.title || loc.id} · 任务 ${itemId}）· ${stLabel}`,
  };
}

/** 找一条条目里的 source 字段 key 与它的 items（没有 source 字段 → 报错指路）。 */
async function sourceOf(ref: string | undefined) {
  const got = await getEntry(ref);
  const defs = (got.entryFields || []) as Array<{ key: string; type?: string; label?: string }>;
  const def = defs.find((d) => d.type === 'source' || isSourceKey(d.key));
  if (!def) throw notFound(`条目「${got.title || got.id}」没有原始资料字段（source）`);
  const raw = got.values?.[def.key];
  const items: SourceItem[] = Array.isArray(raw) ? (raw as SourceItem[]) : [];
  return { entry: got, key: def.key, label: def.label || '原始资料', items };
}

/** store 里的 source 结构行（跨条目扫描用）。 */
function sourceRowOf(rows: EntryFieldView[] | null | undefined): EntryFieldView | null {
  return (rows || []).find((r) => r.kind !== 'container' && (r.type === 'source' || isSourceKey(r.key))) || null;
}

function itemsOf(entry: StoreEntry | null | undefined, key: string): SourceItem[] {
  return normalizeSourceItems(entry?.values?.[key]) || [];
}

/** 状态过滤：`all` 或逗号分隔的若干状态；缺省 = pending。 */
function statusFilter(raw: unknown): SourceCommandStatus[] | null {
  const text = String(raw ?? '').trim();
  if (!text) return ['pending'];
  if (text === 'all') return null;
  const list = text.split(/[,，、\s]+/).filter(Boolean);
  const bad = list.filter((s) => !isCommandStatus(s));
  if (bad.length) {
    throw badInput(`--status 只能是 ${COMMAND_STATUSES.join(' / ')} 或 all，收到 ${JSON.stringify(bad.join(','))}`);
  }
  return [...new Set(list)] as SourceCommandStatus[];
}

/** `entry source`：列命令条目（默认全部状态；`--status pending` 只看待领取）。 */
export async function listSourceCommands(ctx: { ref?: string; status?: string } = {}) {
  const { entry, items } = await sourceOf(ctx.ref);
  const want = String(ctx.status || '').trim();
  const wanted = want && want !== 'all' ? statusFilter(want) : null;
  const expand = (text: string) => expandEntryMentions(entry as any, text);
  const rows = items
    .filter(isCommandItem)
    .filter((it) => !wanted || wanted.includes(commandStatus(it)))
    .map((it) => viewOf(it, expand));
  return {
    entry: { id: entry.id, title: entry.title },
    total: rows.length,
    pending: rows.filter((r) => r.status === 'pending').length,
    commands: rows,
  };
}

/** `task add`：把一条任务输入袋里，返回 ack（输入 = 提交，状态默认待领取）；可带附件（--file）。 */
export async function addSourceCommand(ctx: {
  ref?: string;
  command?: string;
  status?: string;
  name?: string;
  /** 携带的附件（本机路径，可数组）：先进附件库，再作为附件条目入袋并挂到任务 files 上。 */
  file?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ctx.ref);
  const row = sourceRowOf(entryStructures(store).get(target.id) || null);
  if (!row) throw badInput(`条目「${target.title || target.id}」没有「原始资料」字段（source）——先跑 nx-sk source ensure 补上`);
  const command = normalizeCommandInput(String(ctx.command ?? ''));
  if (!command || command === 'nx-sk') {
    throw badInput('要给一条任务：nx-sk task add <条目> --command "entry add-field <条目> --name 项目名称 --type text"');
  }
  const status = String(ctx.status || 'pending').trim();
  if (status !== 'draft' && status !== 'pending') {
    throw badInput('入袋状态只能是 draft（草稿）或 pending（待领取）');
  }
  const items = itemsOf(target, row.key);
  const rawFiles = ctx.file === undefined || ctx.file === null ? [] : (Array.isArray(ctx.file) ? ctx.file : [ctx.file]);
  const filePaths = rawFiles.map((x) => String(x || '').trim()).filter(Boolean);
  if (ctx['dry-run']) {
    const stub = makeCommandItem(command, { id: newId('s'), status });
    if (ctx.name) stub.name = String(ctx.name);
    return {
      status: 'skipped', dryRun: true, wouldAdd: viewOf(stub), command: viewOf(stub),
      ack: ackOf(target, row, stub), count: items.length + 1,
      wouldAttach: filePaths,
    };
  }
  // 先导入附件（与 source add --file 同一条链：原件进附件库，袋里只记 fileId）。
  const attached: SourceItem[] = [];
  for (const path of filePaths) {
    const outcome = await att.importLocalFile(store, { path, copy: true, category: 'other' });
    if (!outcome.record) continue;
    if (!outcome.duplicate) await mutateStore((s) => { s.files.push(outcome.record!); });
    attached.push(makeFileItem(outcome.record.id, { id: newId('s'), name: outcome.record.name }));
  }
  const item = makeCommandItem(command, { id: newId('s'), status, files: attached.map((f) => String(f.id)) });
  if (ctx.name) item.name = String(ctx.name);
  const ack = ackOf(target, row, item);
  const next = [...items, ...attached, item];
  await updateEntry(target.id, { set: { [row.key]: next } });
  return {
    status: 'ok', ack, command: viewOf(item), attached: attached.map((f) => String(f.id)),
    count: next.length,
  };
}

/** `entry source-mark` / `task mark`：把某条任务的状态/结果写回（原文不改；任务完成联动其携带的附件）。 */
export async function markSourceCommand(ctx: {
  ref?: string;
  item?: string;
  status?: string;
  result?: string;
  'dry-run'?: boolean;
} = {}) {
  const { entry, key, label, items } = await sourceOf(ctx.ref);
  const id = String(ctx.item || '').trim();
  if (!id) throw badInput('用法: entry source-mark <条目> <itemId> --status done|failed|pending|draft|deleted');
  const status = String(ctx.status || '').trim();
  if (!isCommandStatus(status)) {
    throw badInput(`--status 只能是 ${COMMAND_STATUSES.join(' / ')}`);
  }
  const idx = items.findIndex((it) => String(it.id) === id);
  if (idx < 0) throw notFound(`原始资料里没有 id 为 ${id} 的条目`);
  const cur = items[idx];
  if (!isTaskItem(cur)) throw badInput(`条目 ${id} 不是任务条目（source 只有任务 / 附件两种，附件请用 source update）`);
  const from = commandStatus(cur);
  if (!canTransition(from, status)) {
    throw badInput(`状态不能从「${COMMAND_STATUS_LABEL[from]}」直接改成「${COMMAND_STATUS_LABEL[status]}」（先退回待领取再执行）`);
  }
  const at = new Date().toISOString();
  const patch = {
    status,
    // 结果单独记；`--result` 没给就保留上一次的结果（别把执行痕迹抹掉）
    ...(ctx.result !== undefined ? { result: String(ctx.result) } : {}),
    ...(status === 'done' || status === 'failed' ? { executedAt: at, deletedAt: '' } : {}),
    ...(status === 'draft' || status === 'pending' ? { executedAt: '', deletedAt: '' } : {}),
    ...(status === 'deleted' ? { deletedAt: at } : {}),
  };
  // 唯一写口径（shared 的 applyTaskPatch）：任务完成时它携带的附件一起标 done，退回待领取时退回 pending。
  const next = applyTaskPatch(items, id, patch, at);
  const nextItem = next.find((it) => String(it.id) === id)!;
  const linked = new Set(taskFiles(nextItem));
  const filesUpdated = next.filter((it, i) => isFileItem(it) && linked.has(String(it.id))
    && (items[i] as SourceItem)?.status !== it.status).map((it) => String(it.id));
  const ack = ackOf(entry, { key, label }, nextItem);
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, wouldChange: viewOf(nextItem), command: viewOf(nextItem), ack, filesUpdated,
    };
  }
  await updateEntry(entry.id, { set: { [key]: next } });
  return { entry: { id: entry.id, title: entry.title }, command: viewOf(nextItem), ack, filesUpdated };
}

/** `task update`：显式修改一条命令任务的原文（人点了保存才改；状态回写仍不改原文）。 */
export async function updateSourceCommand(ctx: {
  ref?: string;
  item?: unknown;
  command?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const { entry, key, label, items } = await sourceOf(ctx.ref);
  const id = String(ctx.item || '').trim();
  if (!id) throw badInput('用法: nx-sk task update <条目> <itemId> --command "entry add-field <条目> --name 项目名称 --type text"');
  const idx = items.findIndex((it) => String(it.id) === id);
  if (idx < 0) throw notFound(`原始资料里没有 id 为 ${id} 的条目`);
  const cur = items[idx];
  if (!isTaskItem(cur)) throw badInput(`条目 ${id} 不是任务条目（source 只有任务 / 附件两种）`);
  const command = normalizeCommandInput(String(ctx.command ?? ''));
  if (!command || command === 'nx-sk') {
    throw badInput('要给新任务：nx-sk task update <条目> <itemId> --command "entry add-field <条目> --name 项目名称 --type text"');
  }
  const before = commandText(cur);
  const nextCommand = commandText({ text: command } as SourceItem);
  const ackOfNext = (item: SourceItem) => ackOf(entry, { key, label }, item);
  if (nextCommand === before) {
    return {
      status: 'skipped' as const, reason: '命令原文无变化', entry: { id: entry.id, title: entry.title },
      command: viewOf(cur), resetFrom: '', ack: ackOfNext(cur),
    };
  }
  const from = commandStatus(cur);
  // 改一条已执行 / 失败 / 软删的任务 = 重新提交：回到待领取并清掉旧结果，避免旧产出挂在新命令上。
  const reset = from === 'done' || from === 'failed' || from === 'deleted';
  const firstLine = taskTitleOf(command);
  const edited: SourceItem = { ...cur, text: command, name: firstLine };
  let next = items.map((it, i) => (i === idx ? edited : it));
  // 重置状态走 applyTaskPatch：已完成的附件也随任务退回 pending（重做时口径一致）。
  if (reset) next = applyTaskPatch(next, id, { status: 'pending', result: '', executedAt: '', deletedAt: '' });
  const nextItem = next.find((it) => String(it.id) === id)!;
  const ack = ackOfNext(nextItem);
  const resetFrom = reset ? COMMAND_STATUS_LABEL[from] : '';
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, wouldChange: viewOf(nextItem), command: viewOf(nextItem), resetFrom, ack };
  }
  await updateEntry(entry.id, { set: { [key]: next } });
  return { status: 'ok' as const, entry: { id: entry.id, title: entry.title }, command: viewOf(nextItem), resetFrom, ack };
}

// ---------------------------------------------------------------------------
// 全局队列：`task list`（快速查还需要完成的命令 + 自动提示词）
// ---------------------------------------------------------------------------

/** 队列里的一条任务（含定位信息与回写命令）。 */
export interface CommandTaskView extends SourceCommandView {
  entryId: string;
  entryTitle: string;
  entryDesc: string;
  fieldKey: string;
  fieldLabel: string;
  /** 唯一指回这条任务的定位串。 */
  locate: string;
  /** 执行完之后原样敲这条回写。 */
  mark: string;
  /** 面板深链（谁要人看时直接打开这个条目）。 */
  open: string;
}

function taskOf(
  entry: StoreEntry,
  field: EntryFieldView,
  item: SourceItem,
  expandText?: (text: string) => string,
): CommandTaskView {
  const view = viewOf(item, expandText);
  return {
    ...view,
    entryId: String(entry.id),
    entryTitle: String(entry.title || ''),
    entryDesc: String(entry.desc || ''),
    fieldKey: String(field.key),
    fieldLabel: String(field.label || '原始资料'),
    locate: `entry:${entry.id}/source:${field.key}/item:${view.id}`,
    mark: markCommandOf(entry.id, view.id),
    open: `#/entries?entry=${encodeURIComponent(String(entry.id))}`,
  };
}

/** 队列任务汇总（默认只列待领取）。 */
export async function listCommandTasks(ctx: {
  status?: string;
  entry?: string;
  limit?: number;
  prompt?: boolean;
} = {}) {
  const store = await loadStore();
  const want = statusFilter(ctx.status);
  const only = ctx.entry ? resolveEntry(store, ctx.entry) : null;
  const structures = entryStructures(store);
  const expand = (text: string) => expandSourceMentions(store, structures, text);
  const tasks: CommandTaskView[] = [];
  for (const entry of store.entries) {
    if (only && entry.id !== only.id) continue;
    const row = sourceRowOf(structures.get(entry.id) || null);
    if (!row) continue;
    for (const item of itemsOf(entry, row.key)) {
      if (!isCommandItem(item)) continue;
      if (want && !want.includes(commandStatus(item))) continue;
      tasks.push(taskOf(entry, row, item, expand));
    }
  }
  tasks.sort((a, b) => String(a.ackAt || a.addedAt).localeCompare(String(b.ackAt || b.addedAt)));
  const limit = Math.min(500, Math.max(1, Math.trunc(Number(ctx.limit)) || 100));
  const page = tasks.slice(0, limit);
  return {
    count: page.length,
    total: tasks.length,
    pending: tasks.filter((t) => t.status === 'pending').length,
    tasks: page,
    ...(ctx.prompt ? { prompt: commandPrompt(page) } : {}),
  };
}

/**
 * 自动提示词封装：给外部 AI 一段可直接粘贴的说明 + 每条任务的关键定位信息。
 *
 * 定位信息是这段提示词**唯一**不能省的东西：AI 在另一个进程里，
 * 只看见「建个字段」不知道建到哪个条目，串条目是这类任务最常见的错。
 */
export function commandPrompt(tasks: CommandTaskView[]): string {
  if (!tasks.length) return 'nx-sk 里没有待完成的命令任务。';
  const lines = [
    `你在 nx-sk 里领取命令任务（共 ${tasks.length} 条）。每条都带定位信息：条目 id / 标题、原始资料字段 key、资料 id。`,
    '按顺序用 nx-sk CLI 原样执行命令，原文一个字都不要改。',
    '每条完成后回写状态：成功用 --status done，失败用 --status failed 并把原因写进 --result：',
    '  nx-sk task mark <条目id> <资料id> --status done --result "<结果>"',
    '任务如果携带附件（files），标 done 时这些附件会自动完成（done）。',
    '',
  ];
  tasks.forEach((t, i) => {
    lines.push(`[${i + 1}] ${t.entryTitle || '(无标题)'}（${t.entryId}）· 字段「${t.fieldLabel}」(${t.fieldKey}) · 资料 ${t.id}`);
    lines.push(`    命令：nx-sk ${t.command}`);
    lines.push(`    回写：${t.mark}`);
    if (t.status !== 'pending') lines.push(`    当前状态：${t.statusLabel}`);
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 历史：按字段历史版本还原每条任务的提交与状态变化
// ---------------------------------------------------------------------------

export interface CommandTaskEvent {
  kind: 'submit' | 'status' | 'result' | 'edit' | 'removed';
  at: string;
  rev: number;
  from: string;
  to: string;
  label: string;
  note: string;
}

export interface CommandTaskHistory {
  id: string;
  command: string;
  status: SourceCommandStatus;
  statusLabel: string;
  result: string;
  ackAt: string;
  addedAt: string;
  executedAt: string;
  deletedAt: string;
  /** 已经不在袋里（硬删）；软删是 status=deleted，仍在袋里。 */
  removed: boolean;
  events: CommandTaskEvent[];
}

function parseHistoryItems(raw: string | null): SourceItem[] {
  if (raw === null || raw === undefined) return [];
  let value: unknown = raw;
  try { value = JSON.parse(raw); } catch { return []; }
  try { return normalizeSourceItems(value) || []; } catch { return []; }
}

/** 按字段历史版本还原命令任务（每条任务的事件链 + 当前状态）。 */
export async function getCommandHistory(ctx: { ref?: string; limit?: number } = {}) {
  const store = await loadStore();
  const entry = resolveEntry(store, ctx.ref);
  const row = sourceRowOf(entryStructures(store).get(entry.id) || null);
  if (!row) throw notFound(`条目「${entry.title || entry.id}」没有原始资料字段（source）`);
  const current = itemsOf(entry, row.key);
  const data = await fieldHistoryOf(entry.id, row.key, Math.min(500, Math.max(1, Math.trunc(Number(ctx.limit)) || 200)));
  const rows = [...(data?.rows || [])].sort((a, b) => a.rev - b.rev);

  // 快照序列：第一条历史的 prevValue 是「改动之前」，不然最早那条命令看不到「提交」事件。
  const snapshots: Array<{ rev: number; at: string; items: SourceItem[] }> = [];
  if (rows.length) {
    const before = parseHistoryItems(rows[0].prevValue);
    if (before.length) snapshots.push({ rev: Math.max(0, rows[0].rev - 1), at: '', items: before });
  }
  for (const r of rows) snapshots.push({ rev: r.rev, at: r.at, items: parseHistoryItems(r.value) });
  if (!snapshots.length && current.length) snapshots.push({ rev: 0, at: '', items: current });

  const tasks = new Map<string, CommandTaskHistory>();
  for (const snap of snapshots) {
    const seen = new Set<string>();
    for (const item of snap.items) {
      if (!isCommandItem(item)) continue;
      const id = String(item.id || '');
      if (!id) continue;
      seen.add(id);
      const st = commandStatus(item);
      const result = commandResult(item);
      const ackAt = commandAckAt(item);
      const addedAt = String(item.addedAt || '');
      const executedAt = String(item.executedAt || '');
      const deletedAt = String(item.deletedAt || '');
      const task = tasks.get(id);
      if (!task) {
        tasks.set(id, {
          id,
          command: commandText(item),
          status: st,
          statusLabel: COMMAND_STATUS_LABEL[st],
          result,
          ackAt,
          addedAt,
          executedAt,
          deletedAt,
          removed: false,
          events: [{
            kind: 'submit', at: ackAt || addedAt || snap.at, rev: snap.rev,
            from: '', to: st, label: `入袋 · ${COMMAND_STATUS_LABEL[st]}`, note: '',
          }],
        });
        continue;
      }
      const cmd = commandText(item);
      if (cmd !== task.command) {
        task.events.push({
          kind: 'edit', at: snap.at || '', rev: snap.rev,
          from: st, to: st, label: '修改任务', note: cmd.slice(0, 80),
        });
        task.command = cmd;
      }
      if (task.status !== st) {
        task.events.push({
          kind: 'status', at: snap.at || executedAt || deletedAt || addedAt, rev: snap.rev,
          from: task.status, to: st,
          label: `${COMMAND_STATUS_LABEL[task.status]} → ${COMMAND_STATUS_LABEL[st]}`,
          note: result,
        });
      } else if (result && result !== task.result) {
        task.events.push({
          kind: 'result', at: snap.at || '', rev: snap.rev,
          from: st, to: st, label: '结果更新', note: result,
        });
      }
      Object.assign(task, {
        status: st, statusLabel: COMMAND_STATUS_LABEL[st], result,
        ackAt: ackAt || task.ackAt, addedAt: addedAt || task.addedAt,
        executedAt, deletedAt, removed: false,
      });
    }
    for (const task of tasks.values()) {
      if (seen.has(task.id) || task.removed) continue;
      task.removed = true;
      task.events.push({
        kind: 'removed', at: snap.at || '', rev: snap.rev,
        from: task.status, to: 'removed', label: '从袋里移除（无记录）', note: '',
      });
    }
  }

  // 当前值才是权威：历史可能被保留策略裁掉，当前状态不能因此倒退。
  const live = new Map(current.filter(isCommandItem).map((it) => [String(it.id || ''), it]));
  for (const [id, item] of live) {
    const st = commandStatus(item);
    const result = commandResult(item);
    const task = tasks.get(id);
    const addedAt = String(item.addedAt || '');
    const executedAt = String(item.executedAt || '');
    const deletedAt = String(item.deletedAt || '');
    const ackAt = commandAckAt(item);
    if (!task) {
      tasks.set(id, {
        id, command: commandText(item), status: st, statusLabel: COMMAND_STATUS_LABEL[st], result,
        ackAt, addedAt, executedAt, deletedAt, removed: false,
        events: [{ kind: 'submit', at: ackAt || addedAt, rev: 0, from: '', to: st, label: `入袋 · ${COMMAND_STATUS_LABEL[st]}`, note: '' }],
      });
      continue;
    }
    const liveCmd = commandText(item);
    if (liveCmd !== task.command) {
      task.events.push({
        kind: 'edit', at: executedAt || addedAt || '', rev: 0,
        from: st, to: st, label: '修改任务', note: liveCmd.slice(0, 80),
      });
    }
    Object.assign(task, {
      command: commandText(item), status: st, statusLabel: COMMAND_STATUS_LABEL[st],
      result, ackAt: ackAt || task.ackAt, addedAt: addedAt || task.addedAt,
      executedAt, deletedAt, removed: false,
    });
  }
  for (const [id, task] of tasks) {
    if (!live.has(id)) task.removed = true;
  }

  // 进度：分母排除软删 / 硬删 / 草稿，只算真正要完成的（待领取 + 已执行 + 失败）。
  const list = [...tasks.values()].sort((a, b) => String(a.addedAt || a.ackAt).localeCompare(String(b.addedAt || b.ackAt)));
  const count = (st: SourceCommandStatus) => list.filter((t) => !t.removed && t.status === st).length;
  const counted = list.filter((t) => !t.removed && t.status !== 'deleted' && t.status !== 'draft').length;
  const done = count('done');
  return {
    entry: { id: entry.id, title: entry.title },
    field: { key: row.key, label: row.label || '原始资料' },
    count: list.length,
    progress: {
      total: list.length,
      draft: count('draft'),
      pending: count('pending'),
      done,
      failed: count('failed'),
      deleted: count('deleted'),
      removed: list.filter((t) => t.removed).length,
      donePercent: counted ? Math.round((done / counted) * 100) : 0,
    },
    tasks: list,
    timeline: list
      .flatMap((t) => t.events.map((e) => ({ ...e, taskId: t.id, command: t.command })))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))),
  };
}

// ---------------------------------------------------------------------------
// CLI 人读渲染
// ---------------------------------------------------------------------------

/** CLI 渲染：一行一条，带状态与结果摘要。 */
export function renderSourceCommands(d: Awaited<ReturnType<typeof listSourceCommands>>): string[] {
  const head = `${d.entry.title || d.entry.id} · ${d.total} 条命令（待领取 ${d.pending}）`;
  if (!d.total) return [head, '（没有匹配的命令条目）'];
  return [head, ...d.commands.map((c) => `[${c.statusLabel}] ${c.id}　${c.command}`
    + `\n    ${c.result ? `→ ${c.result.split('\n')[0]}` : ''}`)];
}

/** CLI 渲染：标记结果（带回执，说明定位与下一次回写）。 */
export function renderSourceMark(d: Awaited<ReturnType<typeof markSourceCommand>>): string[] {
  if (d.status === 'skipped') {
    return [`试运行（未落盘）：将把 ${d.wouldChange?.id} 标为「${d.wouldChange?.statusLabel}」`];
  }
  const lines = [
    `已标记 ${d.command.id} 为「${d.command.statusLabel}」`,
    `  任务：${d.command.command}`,
    `  回执：${d.ack.locate}（${d.ack.at}）`,
  ];
  const linked = (d as { filesUpdated?: string[] }).filesUpdated || [];
  if (linked.length) lines.push(`  联动附件：${linked.join('、')}`);
  return lines;
}

/** CLI 渲染：修改任务原文的结果。 */
export function renderTaskUpdate(d: Awaited<ReturnType<typeof updateSourceCommand>>): string[] {
  if (d.status === 'skipped') {
    if ('dryRun' in d && d.dryRun) {
      return [`试运行（未落盘）：将把 ${d.wouldChange?.id} 改为「${d.wouldChange?.command}」`,
        ...(d.resetFrom ? [`  原状态「${d.resetFrom}」会回到待领取（结果清空）`] : [])];
    }
    return [`未修改：${d.reason || '命令原文无变化'}（${d.command.id}）`];
  }
  const lines = [`已更新任务 ${d.command.id}：${d.command.command}`];
  if (d.resetFrom) lines.push(`  原状态「${d.resetFrom}」→ 已回到待领取（旧结果清空）`);
  lines.push(`  回执：${d.ack.locate}`);
  return lines;
}

/** CLI 渲染：入袋回执。 */
export function renderTaskAdd(d: Awaited<ReturnType<typeof addSourceCommand>>): string[] {
  if (d.status === 'skipped') {
    return [`试运行（未落盘）：将入袋 [${d.wouldAdd?.statusLabel}] ${d.wouldAdd?.command}`, `  回执：${d.ack.locate}`];
  }
  return [
    d.ack.message,
    `  定位：${d.ack.locate}`,
    `  命令：nx-sk ${d.command.command}`,
    `  完成后回写：${d.ack.mark}`,
  ];
}

/** CLI 渲染：全局队列（--prompt 时给可直接粘贴的提示词）。 */
export function renderCommandTasks(d: Awaited<ReturnType<typeof listCommandTasks>>): string[] {
  if (d.prompt) return d.prompt.split('\n');
  const lines = [`任务队列 · ${d.count} 条（待领取 ${d.pending}）`];
  if (!d.count) {
    lines.push('（没有匹配的命令任务）');
    lines.push('', '看全部状态: nx-sk task list --status all　　看提示词: nx-sk task list --prompt');
    return lines;
  }
  for (const t of d.tasks) {
    lines.push(`[${t.statusLabel}] ${t.entryTitle || t.entryId}（${t.entryId}）· ${t.id}　${t.command}`);
    lines.push(`    定位：${t.locate}`);
    lines.push(`    回写：${t.mark}`);
    if (t.result) lines.push(`    结果：${t.result.split('\n')[0]}`);
  }
  lines.push('', '要一段可直接粘贴给 AI 的提示词: nx-sk task list --prompt');
  return lines;
}

/** CLI 渲染：任务历史 + 完成进度。 */
export function renderTaskHistory(d: Awaited<ReturnType<typeof getCommandHistory>>): string[] {
  const p = d.progress;
  const denominator = p.pending + p.done + p.failed;
  const lines = [
    `${d.entry.title || d.entry.id} · 命令任务历史 ${p.total} 条 · 完成 ${p.done}/${denominator}（${p.donePercent}%）`,
    `  草稿 ${p.draft} · 待领取 ${p.pending} · 已执行 ${p.done} · 失败 ${p.failed} · 已删除 ${p.deleted}${p.removed ? ` · 已移除 ${p.removed}` : ''}`,
  ];
  if (!d.count) lines.push('  （还没有命令任务）');
  for (const t of d.tasks) {
    lines.push(`  ${t.id} [${t.statusLabel}] ${t.command}${t.result ? `　→ ${t.result.split('\n')[0].slice(0, 80)}` : ''}`);
    for (const e of t.events) {
      lines.push(`      ${e.at ? `${e.at}　` : ''}${e.label}${e.note ? `　${e.note.split('\n')[0].slice(0, 80)}` : ''}`);
    }
  }
  return lines;
}
