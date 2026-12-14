// quick 模块（任务 #105）：把「左贴右答」做成**两端同源**的能力。
//
// 三个 action 分工：
//   · `quick.ask`      —— 生成（HTTP 走 SSE 流；CLI 收成完整文本打印）；
//   · `quick.history`  —— 读某个字段的历史轮次（工作台 peek 用；CLI 也能看）；
//   · `quick.config`   —— 看当前生效的平台 / 地址 / 模型（不含 key 明文）。
//
// 生成**不写库**：面板拿到流之后自己决定何时把结果写回字段（用户点保存 / 自动保存）。
// 这样「发一次请求」与「存一条历史」是两件事，CLI 试跑不会污染条目。
import { badInput, notFound } from '../../core/errors.ts';
import { entryStructures, loadStore } from '../../core/store.ts';
import { resolveEntry } from '../../core/locator.ts';
import { isContainerDef } from '../../shared/defTree.ts';
import { connectionFromSettings, llmComplete } from '../../core/llm/index.ts';
import type { ChatEvent } from '../../core/llm/index.ts';
import {
  QUICK_MAX_INPUT, formatQuick, hasInputPlaceholder, parseQuick, quickSummary, renderPromptTemplate,
} from '../../shared/fields/quick/index.ts';
import type { FieldDef, QuickDoc } from '../../shared/fields/types.ts';

/** 一次生成请求的上下文（`quick ask` 的入参）。 */
export interface AskCtx {
  entry?: string;
  field?: string;
  input?: string;
  prompt?: string;
  system?: string;
  temperature?: number;
  'max-tokens'?: number;
  'dry-run'?: boolean;
}

/**
 * 在条目自身的结构行里找字段（key 精确优先，其次名称）。
 *
 * 为什么不复用 entries 模块的 `resolveOwnRow`：模块之间不许互相 import（eslint 互依禁列），
 * 共享逻辑只能下沉 core。这里只要「找一行」，实现短到不值得为它加一层 core 抽象。
 */
function findFieldDef(rows: ReturnType<typeof entryStructures> extends Map<string, infer R> ? R : never, rawKey: unknown): FieldDef | null {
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

/** 解析出这次要用的提示词模板：flag 优先，其次字段值里存的。 */
function promptOf(ctx: AskCtx, doc: QuickDoc | null): string {
  const fromFlag = String(ctx.prompt ?? '');
  if (fromFlag.trim()) return fromFlag;
  return doc?.prompt || '';
}

/**
 * 找到字段（给了 entry + field 时）。两者都缺 = 纯试跑：不碰库，只按 flag 里的模板跑。
 * 找不到字段时报 notFound，并把现有字段列出来——这是面板与 CLI 都会遇到的错。
 */
async function locateField(ctx: AskCtx): Promise<{ doc: QuickDoc | null }> {
  if (!ctx.entry || !ctx.field) return { doc: null };
  const store = await loadStore();
  const target = resolveEntry(store, ctx.entry);
  const rows = entryStructures(store).get(target.id) || [];
  const def = findFieldDef(rows, ctx.field);
  if (!def) {
    const names = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => String((r.spec as { label?: string } | null)?.label || r.key))
      .join('、') || '（没有字段）';
    throw notFound(`条目「${target.title || target.id}」没有字段「${ctx.field}」——现有：${names}`);
  }
  const raw = target.values[def.key];
  return { doc: raw ? parseQuick(raw) : null };
}

/** 组装这次真正发出去的请求（dry-run 与真跑共用，绝不漂移）。 */
export async function prepareAsk(ctx: AskCtx) {
  const input = String(ctx.input ?? '').slice(0, QUICK_MAX_INPUT);
  if (!input.trim()) throw badInput('没有要处理的正文：把原文写进 input（面板里是左边那栏）');
  const { doc } = await locateField(ctx);
  const template = promptOf(ctx, doc);
  const prompt = renderPromptTemplate(template, input);
  return { input, template, prompt, hasPlaceholder: hasInputPlaceholder(template) };
}

/** 当前生效的连接（不含 key 明文）。 */
export async function quickConfig() {
  const store = await loadStore();
  const conn = connectionFromSettings(store.settings as unknown as Record<string, unknown>);
  return {
    provider: conn.provider,
    baseUrl: conn.baseUrl,
    model: conn.model,
    configured: conn.apiKey !== '',
  };
}

export function renderQuickConfig(d: Awaited<ReturnType<typeof quickConfig>>): string {
  return [
    `平台: ${d.provider}`,
    `地址: ${d.baseUrl}`,
    `模型: ${d.model}`,
    `key:  ${d.configured ? '已配置' : '未配置（nx-sk setting set --set llmApiKey=sk-...）'}`,
  ].join('\n');
}

/** 读历史轮次（新的在前）。 */
export async function quickHistory(ctx: { entry?: string; field?: string; limit?: number } = {}) {
  if (!ctx.entry || !ctx.field) throw badInput('要指定条目与字段：nx-sk quick history --entry <条目> --field <字段名>');
  const { doc } = await locateField({ entry: ctx.entry, field: ctx.field });
  const limit = Math.max(1, Math.min(200, Math.trunc(Number(ctx.limit) || 20)));
  const turns = (doc?.turns || []).slice(-limit).reverse();
  return { count: turns.length, total: doc?.turns.length || 0, summary: doc ? quickSummary(doc) : '（空）', turns };
}

export function renderQuickHistory(d: Awaited<ReturnType<typeof quickHistory>>): string {
  const lines = [`历史：${d.count} / ${d.total} 轮 · ${d.summary}`];
  for (const t of d.turns) {
    const input = t.input.trim().replace(/\s+/g, ' ').slice(0, 50);
    const output = t.output.trim().replace(/\s+/g, ' ').slice(0, 80);
    lines.push(`  [${t.status}] ${input}${input.length >= 50 ? '…' : ''}`);
    lines.push(`      → ${output}${output.length >= 80 ? '…' : ''}`);
    if (t.error) lines.push(`      错误：${t.error}`);
  }
  return lines.join('\n');
}

/**
 * CLI / 非流式出口：把事件流收成完整文本。
 * `dry-run` 只算提示词、不发请求（与 route 的 dry-run 同一口径）。
 */
export async function quickAsk(ctx: AskCtx, opts: { signal?: AbortSignal } = {}) {
  const prepared = await prepareAsk(ctx);
  if (ctx['dry-run']) {
    return {
      status: 'skipped',
      dryRun: true,
      input: prepared.input,
      template: prepared.template,
      hasPlaceholder: prepared.hasPlaceholder,
      prompt: prepared.prompt,
    };
  }
  const out = await llmComplete({
    prompt: prepared.prompt,
    ...(ctx.system ? { system: ctx.system } : {}),
    ...(Number.isFinite(ctx.temperature) ? { temperature: ctx.temperature } : {}),
    ...(Number.isFinite(ctx['max-tokens']) ? { maxOutputTokens: ctx['max-tokens'] } : {}),
  }, opts);
  return { status: 'ok', text: out.text, connection: out.connection, prompt: prepared.prompt };
}

export function renderQuickAsk(d: Awaited<ReturnType<typeof quickAsk>>): string {
  if ((d as { dryRun?: boolean }).dryRun) {
    const dry = d as { template: string; hasPlaceholder: boolean; prompt: string };
    const note = dry.hasPlaceholder
      ? '模板里有 {{input}} 占位符：正文会替换进模板。'
      : '模板里没有占位符：正文会接在模板后面（空一行）。';
    return [
      '试运行（未发请求）。',
      note,
      '真正会发出去的提示词：',
      dry.prompt,
    ].join('\n');
  }
  const ok = d as { text: string; connection: { provider: string; model: string } };
  return `${ok.text}\n\n— ${ok.connection.provider} · ${ok.connection.model}`;
}

/**
 * 流式出口（HTTP SSE 用）：把事件流原样交给调用方（runtime 的 serveRaw 写 SSE）。
 * 这里只把「提示词准备」与「事件流」串起来，不做任何 HTTP 细节。
 */
export async function quickStream(ctx: AskCtx, opts: { signal?: AbortSignal } = {}): Promise<{
  prepared: Awaited<ReturnType<typeof prepareAsk>>;
  events: AsyncIterable<ChatEvent>;
  connection: { provider: string; model: string };
}> {
  const prepared = await prepareAsk(ctx);
  const { llmChat, createLlmDeps } = await import('../../core/llm/index.ts');
  const deps = createLlmDeps();
  const conn = await deps.connection.resolve();
  const events = llmChat({
    prompt: prepared.prompt,
    ...(ctx.system ? { system: ctx.system } : {}),
    ...(Number.isFinite(ctx.temperature) ? { temperature: ctx.temperature } : {}),
    ...(Number.isFinite(ctx['max-tokens']) ? { maxOutputTokens: ctx['max-tokens'] } : {}),
  }, opts, deps);
  return { prepared, events, connection: { provider: conn.provider, model: conn.model } };
}

/** 列表页一行摘要。 */
export function briefOf(value: unknown): string {
  if (!value || typeof value !== 'object') return '空';
  try { return quickSummary(parseQuick(value)); } catch { return '空'; }
}

/** 只读校验：面板保存前本地先跑一遍，坏值立刻可见（不落盘）。 */
export function validateDoc(value: unknown): { ok: boolean; doc: QuickDoc } {
  const doc = parseQuick(value);
  return { ok: !!formatQuick(doc), doc };
}
