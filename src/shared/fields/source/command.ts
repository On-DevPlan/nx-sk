// source 字段的**命令条目**（任务 #114）：一段建条目/建字段的 nx-sk 命令原文，
// 放在 source 袋里等「领取」——外部的 AI 用 CLI 把 source 字段读走（`entry get` 就能拿到
// 命令原文与状态），照着执行完成条目搭建；面板上的「领取并执行」是同一条链的快捷入口。
//
// 本文件是**解析器 + 状态机**，零依赖（面板会打包 src/shared/**）：
//   · 白名单：只认「建条目 / 建字段 / 改条目描述」这一类**结构化**命令；
//     白名单外、参数不全、有歧义 → 一律**不执行**（result 里写原因，status 标失败）。
//   · 解析结果 = `{ actionId, ctx }`，正好是 `POST /api/cli` 的请求体形状
//     （runtime/api.ts 的 CLI 代理口；actionId + 未经强转的 flag 原值，强转由 applySpec 做）。
//   · 状态机（任务 #117，对齐 nx-kv 的任务生命周期）：
//       draft（草稿）→ pending（待领取）→ done（已执行）/ failed（执行失败）
//       → deleted（已删除，**软删**：命令与结果都留在袋里，历史仍可查）
//     命令**原文与状态要能被 AI 读到、执行后能回写**——这是整条链的契约。
//     入袋即记 `ackAt`（回执时间）：输入方拿到 ack，外部 AI 从库里读得到确认。
//
// 命令写法 = nx-sk CLI 原样（不是新 DSL）：
//   entry add --title 项目甲 --desc 一句话 --parent <条目id>
//   entry add-field <条目> --name 项目名称 --type text
//   entry update <条目> --desc 新的说明 --set 标签=值
// 引号里可以有空格；`--flag 值` / `--flag=值` 两种写法都认。
import type { SourceItem } from '../types.ts';

// ---------------------------------------------------------------------------
// 状态：一条命令的生命周期（草稿 → 待领取 → 已执行 / 执行失败 → 已删除）
// ---------------------------------------------------------------------------

export type SourceCommandStatus = 'draft' | 'pending' | 'done' | 'failed' | 'deleted';

/** 全部合法状态（读侧校验、CLI 过滤都用它，不再各写一份名单）。 */
export const COMMAND_STATUSES: readonly SourceCommandStatus[] = ['draft', 'pending', 'done', 'failed', 'deleted'];

/** 状态的中文标签（面板清单与 CLI format 共用一份）。 */
export const COMMAND_STATUS_LABEL: Record<SourceCommandStatus, string> = {
  draft: '草稿',
  pending: '待领取',
  done: '已执行',
  failed: '执行失败',
  deleted: '已删除',
};

/**
 * 状态机：从某个状态可以走到哪些状态。
 *
 * 为什么允许回头：任务会被重做（done → pending）、失败会被重试（failed → pending），
 * 删除是**软删**（deleted → pending 找回）。不允许的是「已删除直接变已执行」——
 * 那等于跳过重新领取，历史会出现一条没有领取记录的执行。
 */
export const COMMAND_STATUS_TRANSITIONS: Record<SourceCommandStatus, readonly SourceCommandStatus[]> = {
  draft: ['pending', 'deleted'],
  pending: ['draft', 'done', 'failed', 'deleted'],
  failed: ['draft', 'pending', 'done', 'deleted'],
  done: ['pending', 'failed', 'deleted'],
  deleted: ['draft', 'pending'],
};

/** 这个状态值是不是合法状态（历史脏数据 / 手写 JSON 的读边界）。 */
export function isCommandStatus(value: unknown): value is SourceCommandStatus {
  return typeof value === 'string' && (COMMAND_STATUSES as readonly string[]).includes(value);
}

/** 状态转移是否合法（同状态 = 幂等，放行）。 */
export function canTransition(from: SourceCommandStatus, to: SourceCommandStatus): boolean {
  return from === to || COMMAND_STATUS_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------
// item 判定：一条 source item 是不是「命令条目」
// ---------------------------------------------------------------------------

/** text item 的正文以这个前缀开头 = 它是一条命令（原文仍是 nx-sk CLI）。 */
export const COMMAND_PREFIX = 'nx-sk ';

/**
 * 把输入规整成一条命令原文：已经带 `nx-sk ` 就照原样，否则补上前缀。
 * 只做这一件事——不校验白名单（白名单外的命令也要能先入袋，由执行方拒绝并记原因）。
 */
export function normalizeCommandInput(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (text === COMMAND_PREFIX.trim()) return COMMAND_PREFIX.trim();
  if (text.startsWith(COMMAND_PREFIX)) return text;
  if (text.startsWith(COMMAND_PREFIX.trim())) return `${COMMAND_PREFIX}${text.slice(COMMAND_PREFIX.trim().length).trimStart()}`;
  return `${COMMAND_PREFIX}${text}`;
}

/** 一条 item 是命令条目吗（text 且以 `nx-sk ` 开头）。 */
export function isCommandItem(item: SourceItem | null | undefined): boolean {
  return !!item && item.kind === 'text' && String(item.text || '').startsWith(COMMAND_PREFIX);
}

/**
 * 造一条**新**的命令条目（面板输入条入袋 / CLI 投递用）。
 * 放在这里而不是页面里：`kind: 'text'` 与状态初值是这条形状的一部分，
 * 页面不该自己拼（否则又多一处「命令条目长什么样」的真相）。
 *
 * `ackAt` = 入袋回执时间（任务 #117）：输入方拿到 ack，读到这条的人也知道
 * 「系统确实收下了这条输入」，而不只是看见一条没有时间的文本。
 */
export function makeCommandItem(command: string, opts: {
  id: string;
  addedAt?: string;
  /** 入袋状态：默认 pending（输入 = 提交）；draft = 先存草稿再提交。 */
  status?: SourceCommandStatus;
  ackAt?: string;
}): SourceItem {
  const text = String(command || '').trim();
  const firstLine = text.split('\n').find((l) => l.trim())?.trim().slice(0, 40) || '命令';
  const addedAt = opts.addedAt || new Date().toISOString();
  return {
    id: opts.id,
    kind: 'text',
    name: firstLine,
    text,
    addedAt,
    status: opts.status === 'draft' ? 'draft' : 'pending',
    ackAt: opts.ackAt || addedAt,
  } as SourceItem;
}

/** 读一条命令 item 的状态（没有 / 非法 = 待领取）。 */
export function commandStatus(item: SourceItem | null | undefined): SourceCommandStatus {
  const s = (item as { status?: unknown } | null | undefined)?.status;
  return isCommandStatus(s) ? s : 'pending';
}

/** 入袋回执时间（老数据没有 ackAt 时退回 addedAt）。 */
export function commandAckAt(item: SourceItem | null | undefined): string {
  const it = item as { ackAt?: unknown; addedAt?: unknown } | null | undefined;
  return String(it?.ackAt || it?.addedAt || '');
}

/** 还没被处理掉吗（草稿 / 待领取 = 还需要人或 AI 接手）。 */
export function isOpenCommand(item: SourceItem | null | undefined): boolean {
  const st = commandStatus(item);
  return st === 'draft' || st === 'pending';
}

/** 命令文本（去掉 `nx-sk ` 前缀后的 argv 原文）。 */
export function commandText(item: SourceItem | null | undefined): string {
  const t = String((item as { text?: unknown } | null | undefined)?.text || '');
  return t.startsWith(COMMAND_PREFIX) ? t.slice(COMMAND_PREFIX.length).trim() : t.trim();
}

/** 执行结果的读法（result 是字符串或 { message } 都收）。 */
export function commandResult(item: SourceItem | null | undefined): string {
  const r = (item as { result?: unknown } | null | undefined)?.result;
  if (typeof r === 'string') return r;
  if (r && typeof r === 'object') {
    const o = r as { message?: unknown; error?: unknown };
    return String(o.message ?? o.error ?? '');
  }
  return '';
}

// ---------------------------------------------------------------------------
// 解析：命令原文 → { actionId, ctx }（POST /api/cli 的请求体形状）
// ---------------------------------------------------------------------------

/** 白名单：命令头（去掉 `nx-sk ` 后的前两个词）→ actionId。 */
export const COMMAND_ACTIONS: Record<string, string> = {
  'entry add': 'entry.add',
  'entry add-field': 'entry.add-field',
  'entry update': 'entry.update',
};

/** argv 里的 `--flag` 与它的值拼成一个可执行的 ctx（未经 applySpec 强转的原值）。 */
export interface ParsedCommand {
  ok: boolean;
  /** ok=true 时是要发给 /api/cli 的东西；ok=false 时 reason 说明为什么拒绝。 */
  actionId?: string;
  ctx?: Record<string, unknown>;
  reason?: string;
}

/** 把一段 argv 文本切成 token：支持单双引号里带空格，`--flag=值` 与 `--flag 值` 两种写法。 */
export function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let hasCur = false;
  for (const ch of String(input ?? '')) {
    if (quote) {
      if (ch === quote) { quote = null; } else { cur += ch; }
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; hasCur = true; continue; }
    if (/\s/.test(ch)) {
      if (hasCur) { tokens.push(cur); cur = ''; hasCur = false; }
      continue;
    }
    cur += ch;
    hasCur = true;
  }
  if (hasCur) tokens.push(cur);
  return tokens;
}

/**
 * 把命令原文解析成白名单 action 的 ctx。
 *
 * 拒绝的三种情况（result 里写原因，不猜参数、不静默跳过）：
 *   · 头两个词不在白名单；
 *   · 必备参数缺失（每种命令各自检查，见 REQUIRED 表）;
 *   · `--flag` 后面没跟值（布尔 flag 除外——白名单里只有 dry-run 一个布尔）。
 */
export function parseCommand(input: string): ParsedCommand {
  const text = String(input ?? '').trim();
  if (!text) return { ok: false, reason: '命令是空的' };
  const tokens = tokenizeCommand(text);
  if (!tokens.length) return { ok: false, reason: '命令是空的' };
  // 头两个词认命令；`entry add-field` 三个词是它的正式名，`entry add` 之后不是它的前缀
  const head2 = tokens.slice(0, 2).join(' ');
  const actionId = COMMAND_ACTIONS[head2];
  if (!actionId) {
    return { ok: false, reason: `命令「${head2}（${tokens.join(' ')}）」不在白名单里；支持：${Object.keys(COMMAND_ACTIONS).join(' / ')}。` };
  }
  // 从 tokens 里拆出位置参数与 flags
  const rest = tokens.slice(2);
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    const t = rest[i];
    if (t.startsWith('--')) {
      const body = t.slice(2);
      const eq = body.indexOf('=');
      if (eq >= 0) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else if (i + 1 < rest.length && !rest[i + 1].startsWith('--')) {
        flags[body] = rest[i + 1];
        i += 1;
      } else {
        // 无值：布尔 flag（--dry-run）；别的当缺值报错
        if (body === 'dry-run') flags[body] = true;
        else return { ok: false, reason: `--${body} 缺少值（「--flag 值」或「--flag=值」）` };
      }
    } else {
      positional.push(t);
    }
  }
  // 每种命令的位置参数（action args 声明里的 ref）必须是第一个位置参数
  const ctx: Record<string, unknown> = { ...flags };
  if (positional.length) ctx.ref = positional[0];
  // 必备参数：白名单各命令的「不填就一定做不成」的那几个
  const REQUIRED: Record<string, string[]> = {
    'entry.add': ['title'],
    'entry.add-field': ['name'],
    'entry.update': [],
  };
  for (const f of REQUIRED[actionId]) {
    if (ctx[f] === undefined || ctx[f] === '') {
      return { ok: false, reason: `缺少 --${f}（这条命令必须有它才能执行）` };
    }
  }
  // 有歧义的挡掉：update 没给任何改动 = 什么都不会发生（空跑一次只会让人误以为生效了）
  if (actionId === 'entry.update' && !ctx.set && !ctx.data && !ctx.desc && !ctx.title && !ctx.tags) {
    return { ok: false, reason: 'entry update 没给要改的内容（--set / --desc / --title / --tags）' };
  }
  // kv flag（--set 字段=值）保持字符串原样交给 applySpec（它认识 'kv'）
  return { ok: true, actionId, ctx };
}
