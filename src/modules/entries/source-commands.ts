// 原始资料（source）里的**命令条目**（任务 #114）：给外部 AI 的 CLI 读写口。
//
// 用户的用法：「把结构的命令放在 source 里，让 AI 触发、领取 source 字段，
// 就能完成一个条目的搭建」。所以 AI 需要的两个动作是：
//   · `entry source <条目>`   —— 列出命令条目（id / 状态 / 命令原文 / 上次结果），
//     默认只列命令（source 里的普通文字/附件不掺进来）；`--status pending` 只看待领取。
//   · `entry source-mark <条目> <itemId> --status done|failed|pending [--result 文本]`
//     —— 执行完把状态写回去（原文一个字都不改；结果单独记）。
//
// 面板上的「领取并执行」只是同一条链的快捷入口（走 POST /api/cli，白名单见
// shared/fields/source/command.ts），外部 AI 拿 CLI 跑完同样能回来标状态。
import { badInput, notFound } from '../../core/errors.ts';
import { isSourceKey } from '../../core/fields/source/builtin.ts';
import { getEntry, updateEntry } from './crud.ts';
import {
  commandResult, commandStatus, commandText, isCommandItem,
} from '../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../shared/fields/source/command.ts';
import type { SourceItem } from '../../shared/fields/types.ts';

/** 一条命令的人读/机读视图（CLI --json 与 render 共用）。 */
export interface SourceCommandView {
  id: string;
  status: SourceCommandStatus;
  statusLabel: string;
  command: string;
  text: string;
  result: string;
  executedAt: string;
  addedAt: string;
}

const STATUS_LABEL: Record<SourceCommandStatus, string> = {
  pending: '待领取',
  done: '已执行',
  failed: '执行失败',
};

function viewOf(item: SourceItem): SourceCommandView {
  const st = commandStatus(item);
  return {
    id: String(item.id || ''),
    status: st,
    statusLabel: STATUS_LABEL[st],
    command: commandText(item),
    text: String(item.text || ''),
    result: commandResult(item),
    executedAt: String(item.executedAt || ''),
    addedAt: String(item.addedAt || ''),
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
  return { entry: got, key: def.key, items };
}

/** `entry source`：列命令条目（默认全部状态；`--status pending` 只看待领取）。 */
export async function listSourceCommands(ctx: { ref?: string; status?: string } = {}) {
  const { entry, items } = await sourceOf(ctx.ref);
  const want = String(ctx.status || '').trim();
  if (want && !['pending', 'done', 'failed', 'all'].includes(want)) {
    throw badInput(`--status 只能是 pending / done / failed / all，收到 ${JSON.stringify(want)}`);
  }
  const rows = items
    .filter(isCommandItem)
    .filter((it) => !want || want === 'all' || commandStatus(it) === want)
    .map(viewOf);
  return {
    entry: { id: entry.id, title: entry.title },
    total: rows.length,
    pending: rows.filter((r) => r.status === 'pending').length,
    commands: rows,
  };
}

/** `entry source-mark`：把某条命令的状态/结果写回（原文不改）。 */
export async function markSourceCommand(ctx: {
  ref?: string;
  item?: string;
  status?: string;
  result?: string;
} = {}) {
  const { entry, key, items } = await sourceOf(ctx.ref);
  const id = String(ctx.item || '').trim();
  if (!id) throw badInput('用法: entry source-mark <条目> <itemId> --status done|failed|pending');
  const status = String(ctx.status || '').trim();
  if (!['pending', 'done', 'failed'].includes(status)) {
    throw badInput('--status 只能是 pending / done / failed');
  }
  const idx = items.findIndex((it) => String(it.id) === id);
  if (idx < 0) throw notFound(`原始资料里没有 id 为 ${id} 的条目`);
  if (!isCommandItem(items[idx])) throw badInput(`条目 ${id} 不是命令条目（正文不以 nx-sk 开头）`);
  const next = items.map((it) => (String(it.id) === id
    ? {
      ...it,
      status: status as SourceCommandStatus,
      // 结果单独记；`--result` 没给就保留上一次的结果（别把执行痕迹抹掉）
      ...(ctx.result !== undefined ? { result: String(ctx.result) } : {}),
      ...(status === 'pending' ? { executedAt: '' } : { executedAt: new Date().toISOString() }),
    }
    : it));
  await updateEntry(entry.id, { set: { [key]: next } });
  const saved = next[idx];
  return { entry: { id: entry.id, title: entry.title }, command: viewOf(saved) };
}

/** CLI 渲染：一行一条，带状态与结果摘要。 */
export function renderSourceCommands(d: Awaited<ReturnType<typeof listSourceCommands>>): string[] {
  const head = `${d.entry.title || d.entry.id} · ${d.total} 条命令（待领取 ${d.pending}）`;
  if (!d.total) return [head, '（没有匹配的命令条目）'];
  return [head, ...d.commands.map((c) => `[${c.statusLabel}] ${c.id}　${c.command}`
    + `\n    ${c.result ? `→ ${c.result.split('\n')[0]}` : ''}`)];
}

/** CLI 渲染：标记结果。 */
export function renderSourceMark(d: Awaited<ReturnType<typeof markSourceCommand>>): string[] {
  return [`已标记 ${d.command.id} 为「${d.command.statusLabel}」`, `  命令：${d.command.command}`];
}
