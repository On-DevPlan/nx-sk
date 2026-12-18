// LLM 基础设施 · 适配层：**唯一** import `ai` / `@ai-sdk/*` 的地方。
//
// 为什么用官方 AI SDK 而不是手写 fetch（用户原则「能导入就导入，别自己写」）：
//   · `streamText` 已经把 SSE 解析、增量拼装、错误分类、重试做完；
//   · `@ai-sdk/openai-compatible` 覆盖 OpenAI 官方与一切兼容网关（自建代理、聚合站）；
//   · `@ai-sdk/anthropic` 覆盖 Anthropic 原生协议。
// 我们只做两件事：把连接配置映射成 provider，把 SDK 的错误归到 domain 的 reason。
//
// 两条必须自己拿捏的：
//   1. **动态 import**：SDK 依赖链不小，不用 LLM 的人不该在启动时加载它。
//      放进函数体，只在真的发起请求时 import。
//   2. 不引 `generateObject` / `tool` / `experimental_output`：那要 zod（只是 peerDependency，
//      本项目不装）。我们只取纯文本流，用不到结构化输出。
import { LlmError, reasonOfStatus } from '../domain/types.ts';
import type { ChatEvent, ChatRequest, LlmConnection } from '../domain/types.ts';
import type { ChatModelPort } from '../application/chat.ts';

/** SDK client 的最小形状（测试可注入同形状的假实现，跳过动态 import）。 */
export interface SdkStreamLike {
  textStream: AsyncIterable<string>;
}

export interface SdkLike {
  streamText(cfg: Record<string, unknown>): SdkStreamLike;
}

/** 适配器选项：测试注入用。 */
export interface SdkAdapterOptions {
  /** 直接给一个 `streamText` 同形状的实现（不联网、不 import SDK）。 */
  sdkFactory?: (conn: LlmConnection) => Promise<SdkLike>;
  /** 单次请求超时（毫秒）。 */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 60_000;

/** 动态 import SDK 并构造 `streamText` 同形状的对象。导出是为了测试能验「不静态加载」。 */
export async function loadSdk(): Promise<SdkLike> {
  const [{ streamText }, openaiCompat, anthropic] = await Promise.all([
    import('ai'),
    import('@ai-sdk/openai-compatible'),
    import('@ai-sdk/anthropic'),
  ]);
  return {
    streamText(cfg: Record<string, unknown>) {
      const conn = cfg.__conn as LlmConnection;
      const request = cfg.__request as ChatRequest;
      const model = conn.provider === 'anthropic'
        ? anthropic.createAnthropic({ apiKey: conn.apiKey, baseURL: conn.baseUrl })(conn.model)
        : openaiCompat.createOpenAICompatible({
          name: 'nx-sk',
          apiKey: conn.apiKey,
          baseURL: conn.baseUrl,
        })(conn.model);
      const args: Record<string, unknown> = {
        model,
        prompt: request.prompt,
        ...(request.system ? { system: request.system } : {}),
        ...(Number.isFinite(request.temperature) ? { temperature: request.temperature } : {}),
        ...(Number.isFinite(request.maxOutputTokens) ? { maxOutputTokens: request.maxOutputTokens } : {}),
        ...(cfg.abortSignal ? { abortSignal: cfg.abortSignal } : {}),
        maxRetries: 0,
      };
      return streamText(args as never) as unknown as SdkStreamLike;
    },
  };
}

/** 把任意 SDK 抛出的东西归成 LlmError。不 import SDK 的错误类（那会重新静态加载它）。 */
export function classifySdkError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  const e = err as {
    name?: string; message?: string; statusCode?: number; status?: number; cause?: { name?: string; code?: string };
  } | null | undefined;
  const msg = e && e.message ? e.message : String(err);
  const name = String(e?.name || '');
  const code = String(e?.cause?.code || '');
  if (name === 'AbortError' || name === 'APIUserAbortError') return new LlmError('aborted', '生成已取消');
  if (name === 'TimeoutError' || /timeout/i.test(msg) || code === 'ETIMEDOUT') return new LlmError('timeout', msg);
  if (name === 'APIConnectionError' || name === 'TypeError' || /ECONNREFUSED|ENOTFOUND|ECONNRESET|fetch failed/i.test(msg)) {
    return new LlmError('connection', msg);
  }
  const status = Number(e?.statusCode ?? e?.status);
  if (Number.isFinite(status) && status >= 400) return new LlmError(reasonOfStatus(status), msg, status);
  return new LlmError('bad-shape', msg);
}

/**
 * 把 async 迭代器的错误包成 error 事件（不在这里抛，交给用例统一处理）。
 *
 * `ctrl` 用来还原「为什么中止」：SDK 收到 abort 时只会抛一个笼统的 AbortError，
 * 而我们的中止有超时与用户取消两种，reason 挂在 controller 上，别丢掉它。
 */
async function* guarded(iter: AsyncIterable<string>, ctrl: AbortController): AsyncIterable<ChatEvent> {
  let text = '';
  try {
    for await (const chunk of iter) {
      if (!chunk) continue;
      text += chunk;
      yield { type: 'delta', text: chunk };
    }
    yield { type: 'done', text };
  } catch (err) {
    const reason = ctrl.signal.aborted ? ctrl.signal.reason : null;
    yield { type: 'error', error: reason instanceof LlmError ? reason : classifySdkError(err) };
  }
}

export function createSdkModelPort(opts: SdkAdapterOptions = {}): ChatModelPort {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async *stream(conn, req, { signal }) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new LlmError('timeout', `请求超时（${timeoutMs}ms）`)), timeoutMs);
      const onAbort = () => ctrl.abort(new LlmError('aborted', '生成已取消'));
      if (signal) {
        if (signal.aborted) { clearTimeout(timer); yield { type: 'error', error: new LlmError('aborted', '生成已取消') }; return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        const sdk = opts.sdkFactory ? await opts.sdkFactory(conn) : await loadSdk();
        const result = sdk.streamText({ __conn: conn, __request: req, abortSignal: ctrl.signal });
        yield* guarded(result.textStream, ctrl);
      } catch (err) {
        yield { type: 'error', error: classifySdkError(err) };
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    },
  };
}
