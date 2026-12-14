// LLM 基础设施 · 领域层：**与实现无关的词汇与规则**。
//
// 这一层只回答「一次生成请求长什么样、错误怎么分类、提示词怎么拼」，
// 不认识任何 SDK、不认识 store、不认识 HTTP。换一家模型服务商，
// 这一层的文件一行都不用动。
//
// 依赖方向（见 docs/llm-infrastructure.md）：
//   domain ← application ← infrastructure
//   上层可以 import 下层；下层不许反过来认识上层。

/** 支持的平台。`openai-compatible` 覆盖 OpenAI 官方与一切兼容 `/chat/completions` 的网关。 */
export type LlmProvider = 'openai-compatible' | 'anthropic';

export const LLM_PROVIDERS: readonly LlmProvider[] = ['openai-compatible', 'anthropic'];

export const LLM_PROVIDER_LABELS: Record<LlmProvider, string> = {
  'openai-compatible': 'OpenAI 兼容（含各类 AI 网关）',
  anthropic: 'Anthropic',
};

/** 一次生成的入参（应用层 use case 的输入）。 */
export interface ChatRequest {
  /** 用户正文（已经过提示词模板渲染的**完整**提示词）。 */
  prompt: string;
  /** 追加的系统提示词（可选；不进历史，只影响这一次）。 */
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
}

/** 生成过程中的事件。流式实现按到达顺序吐这些事件；非流式实现吐一个 delta + done。 */
export type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; text: string; usage?: ChatUsage }
  | { type: 'error'; error: LlmError };

export interface ChatUsage {
  inputTokens?: number;
  outputTokens?: number;
}

/** 解析后的连接配置（凭据来源由应用层的端口决定，不在领域层）。 */
export interface LlmConnection {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** 错误分类：面板与 CLI 只认 `reason`，不解析错误文本。 */
export type LlmErrorReason =
  | 'no-key'
  | 'timeout'
  | 'connection'
  | 'aborted'
  | 'http-401'
  | 'http-402'
  | 'http-403'
  | 'http-404'
  | 'http-429'
  | 'http-4xx'
  | 'http-5xx'
  | 'bad-shape';

/**
 * LLM 调用的**唯一错误类型**。
 *
 * 与 route 模块的 JudgeError 同一条纪律：reason 是机器判据，detail 给人看。
 * 不直接抛 SDK 的错误对象——那会把「用的是哪家 SDK」泄漏到面板与 CLI 的文案里。
 */
export class LlmError extends Error {
  reason: LlmErrorReason;
  detail: string;
  status?: number;

  constructor(reason: LlmErrorReason, detail: string, status?: number) {
    super(detail);
    this.name = 'LlmError';
    this.reason = reason;
    this.detail = detail;
    if (status !== undefined) this.status = status;
  }
}

/** 把 HTTP 状态码归成 reason（4xx 细分到几个用户能自己处理的）。 */
export function reasonOfStatus(status: number): LlmErrorReason {
  if (status === 401) return 'http-401';
  if (status === 402) return 'http-402';
  if (status === 403) return 'http-403';
  if (status === 404) return 'http-404';
  if (status === 429) return 'http-429';
  if (status >= 400 && status < 500) return 'http-4xx';
  if (status >= 500) return 'http-5xx';
  return 'bad-shape';
}

/** 给用户看的一句话（面板 toast / CLI stderr 共用，避免两处文案漂移）。 */
export function llmErrorMessage(err: LlmError, conn?: Pick<LlmConnection, 'provider' | 'baseUrl' | 'model'>): string {
  const where = conn ? `（${conn.provider} · ${conn.model}）` : '';
  switch (err.reason) {
    case 'no-key':
      return `还没配大模型的 API key${where}。去设置页填，或：nx-sk setting set --set llmApiKey=sk-...`;
    case 'timeout':
      return `请求超时${where}：模型服务没在限定时间内响应`;
    case 'connection':
      return `连不上模型服务${where}：检查地址是否可达（${conn?.baseUrl || '未配置'}）`;
    case 'aborted':
      return '生成已取消';
    case 'http-401':
      return `鉴权失败（401）${where}：检查 API key 是否有效`;
    case 'http-402':
      return `余额不足（402）${where}：去服务商充值，或换一个平台`;
    case 'http-403':
      return `没有权限（403）${where}：这把 key 可能没有该模型的访问权`;
    case 'http-404':
      return `接口或模型不存在（404）${where}：检查 baseUrl 与模型名`;
    case 'http-429':
      return `被限流（429）${where}：稍等再试，或降低频率`;
    default:
      return `模型服务返回错误${where}：${err.detail}`;
  }
}

/** 平台默认的 API 根（设置页的 placeholder 用它，不在别处再写一遍）。 */
export const DEFAULT_BASE_URLS: Record<LlmProvider, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

/** 默认模型（同样是 placeholder，不是白名单）。 */
export const DEFAULT_MODELS: Record<LlmProvider, string> = {
  'openai-compatible': 'gpt-4o-mini',
  anthropic: 'claude-sonnet-5-5',
};

/** 判断一个值是不是受支持的平台。 */
export function isLlmProvider(v: unknown): v is LlmProvider {
  return typeof v === 'string' && (LLM_PROVIDERS as readonly string[]).includes(v);
}
