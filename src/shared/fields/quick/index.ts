// quick（快速响应）字段的**唯一数据契约**：后端归一、CLI 渲染、面板工作台共用。
//
// 这个字段不是「一段文本」，而是一台小工作台：左边粘一段原文，右边流式出答案，
// 完成后这一轮连同提示词一起进历史。所以值里必须同时有：
//   · `prompt`   —— 用户自己写的提示词模板（`{{input}}` 是正文的占位符）；
//   · `input` / `output` / `status` —— 当前这一轮（面板草稿 + 正在流式的输出）；
//   · `turns`    —— 已完成的历史轮次（输入、输出、实际发出的提示词、模型）。
//
// 提示词模板的渲染放在这里而不是后端：面板要能「发出前先看一眼真正会发什么」，
// CLI 与面板必须算出同一份文本，两份实现迟早漂移。
//
// 本文件零依赖（浏览器会打包 src/shared/**）。
import type { QuickDoc, QuickStatus, QuickTurn } from '../types.ts';

export const QUICK_SCHEMA = 'nx-sk/quick@1';

/** 当前输入最多带多少字符（超出截断，不静默丢整段）。 */
export const QUICK_MAX_INPUT = 100_000;
/** 单轮输出上限：防一份失控回答把整库撑爆。 */
export const QUICK_MAX_OUTPUT = 200_000;
/** 提示词模板上限。 */
export const QUICK_MAX_PROMPT = 20_000;
/** 历史轮次上限：超出丢最旧的（面板会提示）。 */
export const QUICK_MAX_TURNS = 100;

/** 模板里代表「正文」的占位符。中英文都认，避免用户为了写模板去记内部名字。 */
const INPUT_PLACEHOLDERS = ['input', 'text', '正文'];

const STATUSES: readonly QuickStatus[] = ['idle', 'streaming', 'done', 'error'];

function str(v: unknown, max: number): string {
  if (v === null || v === undefined) return '';
  return String(v).slice(0, max);
}

function isoOrEmpty(v: unknown): string {
  const s = str(v, 40).trim();
  return s;
}

function statusOf(v: unknown, hasOutput: boolean): QuickStatus {
  const s = str(v, 20).trim();
  // 存下来还是 streaming = 上次生成中途退出（关面板 / 进程被杀）。
  // 读时收成 error，否则面板会永远转圈，而没有任何请求在跑。
  if (s === 'streaming') return 'error';
  if ((STATUSES as readonly string[]).includes(s)) return s as QuickStatus;
  return hasOutput ? 'done' : 'idle';
}

function blankTurn(): QuickTurn {
  return { id: '', input: '', output: '', status: 'idle' };
}

function parseTurn(raw: unknown, index: number): QuickTurn | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const input = str(o.input, QUICK_MAX_INPUT);
  const output = str(o.output, QUICK_MAX_OUTPUT);
  const error = str(o.error, 2000);
  if (!input.trim() && !output.trim() && !error.trim()) return null;
  return {
    id: str(o.id, 64).trim() || `t${index + 1}`,
    input,
    output,
    status: statusOf(o.status, output.trim() !== ''),
    ...(str(o.prompt, QUICK_MAX_PROMPT) ? { prompt: str(o.prompt, QUICK_MAX_PROMPT) } : {}),
    ...(str(o.provider, 32) ? { provider: str(o.provider, 32) } : {}),
    ...(str(o.model, 120) ? { model: str(o.model, 120) } : {}),
    ...(error ? { error } : {}),
    ...(isoOrEmpty(o.startedAt) ? { startedAt: isoOrEmpty(o.startedAt) } : {}),
    ...(isoOrEmpty(o.finishedAt) ? { finishedAt: isoOrEmpty(o.finishedAt) } : {}),
    ...(o.pinned === true ? { pinned: true } : {}),
  };
}

/** 任意输入 → QuickDoc；空 / 坏输入给空文档，不抛（读侧不能因为一条坏值把条目打挂）。 */
export function parseQuick(raw: unknown): QuickDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return blankDoc();
    try { value = JSON.parse(text); } catch { return blankDoc(); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return blankDoc();
  const o = value as Record<string, unknown>;
  const output = str(o.output, QUICK_MAX_OUTPUT);
  const error = str(o.error, 2000);
  const turns = Array.isArray(o.turns)
    ? o.turns.map(parseTurn).filter((x): x is QuickTurn => x !== null).slice(-QUICK_MAX_TURNS)
    : [];
  return {
    v: 1,
    schema: QUICK_SCHEMA,
    prompt: str(o.prompt, QUICK_MAX_PROMPT),
    input: str(o.input, QUICK_MAX_INPUT),
    output,
    status: statusOf(o.status, output.trim() !== ''),
    turns,
    ...(error ? { error } : {}),
    ...(str(o.provider, 32) ? { provider: str(o.provider, 32) } : {}),
    ...(str(o.model, 120) ? { model: str(o.model, 120) } : {}),
    ...(isoOrEmpty(o.updatedAt) ? { updatedAt: isoOrEmpty(o.updatedAt) } : {}),
  };
}

export function blankDoc(): QuickDoc {
  return {
    v: 1,
    schema: QUICK_SCHEMA,
    prompt: '',
    input: '',
    output: '',
    status: 'idle',
    turns: [],
  };
}

/** 有没有值得落盘的内容：空文档 coerce 成 null，不留一行空壳。 */
export function quickHasContent(doc: QuickDoc): boolean {
  return !!doc.prompt.trim() || !!doc.input.trim() || !!doc.output.trim() || doc.turns.length > 0;
}

/**
 * 把提示词模板渲染成真正发出去的文本。
 *
 * 三条规则（按用户直觉定，不引入模板引擎）：
 *   1. `{{input}}` / `{{text}}` / `{{正文}}` 换成正文，出现几次换几次；
 *   2. 认不出的占位符**原样留着**——用户可能只是写了个花括号，静默删掉更难查；
 *   3. 模板里一个占位符都没有 → 正文接在模板后面（空一行）。
 *      这样「翻译成英文」这种一句话提示词不用记语法也能用。
 */
export function renderPromptTemplate(template: string, input: string): string {
  const tpl = String(template ?? '');
  const text = String(input ?? '');
  if (!tpl.trim()) return text;
  let hit = false;
  const rendered = tpl.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, name: string) => {
    if (INPUT_PLACEHOLDERS.includes(name.trim())) { hit = true; return text; }
    return whole;
  });
  if (hit) return rendered;
  return `${tpl.replace(/\s+$/, '')}\n\n${text}`;
}

/** 模板里有没有写占位符（面板据此提示「正文会接在后面」）。 */
export function hasInputPlaceholder(template: string): boolean {
  return /\{\{\s*(input|text|正文)\s*\}\}/.test(String(template ?? ''));
}

/** 模板 / 列表摘要：一行讲清这是什么。 */
export function quickSummary(doc: QuickDoc): string {
  const prompt = doc.prompt.trim().replace(/\s+/g, ' ');
  const head = prompt ? (prompt.length > 40 ? `${prompt.slice(0, 40)}…` : prompt) : '未写提示词';
  return `${head} · ${doc.turns.length} 条历史`;
}

/** CLI / 模板的人读行。 */
export function formatQuick(doc: QuickDoc): string[] {
  const lines = [quickSummary(doc)];
  if (doc.model) lines.push(`模型：${doc.provider ? `${doc.provider} / ` : ''}${doc.model}`);
  if (doc.status === 'error' && doc.error) lines.push(`上次失败：${doc.error}`);
  const last = doc.turns[doc.turns.length - 1];
  if (last) {
    const inText = last.input.trim().replace(/\s+/g, ' ');
    const outText = last.output.trim().replace(/\s+/g, ' ');
    lines.push(`最近一轮：${inText.slice(0, 40)}${inText.length > 40 ? '…' : ''}`);
    if (outText) lines.push(`  → ${outText.slice(0, 60)}${outText.length > 60 ? '…' : ''}`);
  }
  return lines;
}

/** 新的一轮：id 由调用方给（服务端用时间戳，面板用随机串），这里只保证形状。 */
export function makeTurn(patch: Partial<QuickTurn> = {}): QuickTurn {
  return { ...blankTurn(), ...patch, id: String(patch.id || '').trim() || `t${Date.now().toString(36)}` };
}
