// LLM 基础设施 · 应用层：**用例与端口**。
//
// 这一层把「一次流式生成」编排起来：拿连接配置（经端口）→ 校验 → 交给端口吐事件流。
// 它不 import 任何 SDK：真正调模型的是 infrastructure 里的适配器，
// 通过 `ChatModelPort` 注入。于是「换一家服务商」= 换一个适配器，
// 「在测试里不联网」= 注入一个假适配器。
import { LlmError } from '../domain/types.ts';
import type { ChatEvent, ChatRequest, LlmConnection } from '../domain/types.ts';

/** 出站端口：谁来真正调模型。 */
export interface ChatModelPort {
  /** 流式生成：按到达顺序吐 delta，最后 done 或 error。 */
  stream(conn: LlmConnection, req: ChatRequest, opts: { signal?: AbortSignal }): AsyncIterable<ChatEvent>;
}

/** 入站端口：连接配置从哪来（设置表 / 环境变量 / 测试注入）。 */
export interface LlmConnectionPort {
  resolve(): Promise<LlmConnection>;
}

/** 一次生成的结果（非流式出口用：把事件流收成一段文本）。 */
export interface ChatOutcome {
  text: string;
  connection: Pick<LlmConnection, 'provider' | 'baseUrl' | 'model'>;
}

/**
 * 流式生成用例：唯一入口。
 *
 * 语义：
 *   · 没有 key → 在**发请求之前**抛 no-key（不浪费一次网络往返，也不静默降级）；
 *   · 取消（signal aborted）→ 抛 aborted，调用方据此把状态收成 error 而不是 done；
 *   · 适配器吐 error 事件 → 转成抛出的 LlmError（调用方一处 catch 就够）。
 */
export async function* streamChat(
  deps: { model: ChatModelPort; connection: LlmConnectionPort },
  req: ChatRequest,
  opts: { signal?: AbortSignal } = {},
): AsyncIterable<ChatEvent> {
  const prompt = String(req.prompt ?? '').trim();
  if (!prompt) throw new LlmError('bad-shape', '提示词是空的：先写一句要模型做什么');
  const conn = await deps.connection.resolve();
  if (!conn.apiKey) throw new LlmError('no-key', '没有配置 API key');
  if (!conn.model) throw new LlmError('bad-shape', '没有配置模型名');
  for await (const ev of deps.model.stream(conn, { ...req, prompt }, opts)) {
    if (ev.type === 'error') throw ev.error;
    yield ev;
  }
}

/** 把事件流收成一段完整文本（CLI 的非流式出口用它）。 */
export async function collectChat(
  deps: { model: ChatModelPort; connection: LlmConnectionPort },
  req: ChatRequest,
  opts: { signal?: AbortSignal } = {},
): Promise<ChatOutcome> {
  const conn = await deps.connection.resolve();
  let text = '';
  for await (const ev of streamChat(deps, req, opts)) {
    if (ev.type === 'delta') text += ev.text;
    else if (ev.type === 'done' && ev.text) text = ev.text;
  }
  return { text, connection: { provider: conn.provider, baseUrl: conn.baseUrl, model: conn.model } };
}
