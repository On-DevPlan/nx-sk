// Jev 决策后端（任务 #96）：**唯一** import `@typesafe-ai/sdk` 的地方。
//
// 用官方 SDK 而不是手写 fetch（用户原则「能导入就导入」）：
//   - SDK 无传递依赖，单文件 dist/index.mjs；
//   - 重试 / 超时 / Retry-After / 错误分类（APIError.status、APITimeoutError）都已实现，
//     我们只做「错误 → fallback.reason」的语义映射。
//
// 两条必须自己拿捏的：
//   1. **动态 import**：SDK 声明 engines.node >= 22，而 README 承诺 CLI 只需 18.17。
//      静态 import 会让不用 Jev 的人也在启动时加载它。放进函数体，只在真的走 jev 时加载。
//   2. **compression: false**：Node ≥ 22.15 时 SDK 会把 ≥1KiB 的 body zstd 压缩并发
//      `Content-Encoding: zstd`；jevmodel.org 的文档没有承诺接受压缩请求。多问题 payload
//      必然超过 1KiB，所以显式关掉——代价只是多传几百字节，收益是少一个难查的失败面。
import { badInput } from '../../../core/errors.ts';
import { readRouteApiKey } from '../../settings/service.ts';
import { toPayload } from '../prompt.ts';
import { JudgeError } from '../types.ts';
import type { Ask, AskResult, Judge, ProbMap } from '../types.ts';

/**
 * key 的来源（按优先级）：
 *   1. 环境变量 JEVMODEL_API_KEY —— 覆盖库里的值，适合临时换 key / CI；
 *   2. 本机库**设置表**里的明文（`nx-sk route key set`）—— 日常用法。
 * 任务 #104：设置表这一行是**明文**（用户口径「token 在 db 里可以明文呀」），
 * 和配置文件里的 token 一样；老数据（密文对象 / meta 表旧密文）读时自动转成明文。
 */
export const ENV_KEY = 'JEVMODEL_API_KEY';
/** settings 模块里的设置项名：Jev key 住在设置表这一行（settings.routeApiKey）。 */
export const SECRET_NAME = 'routeApiKey';
export const DEFAULT_BASE_URL = 'https://jevmodel.org';

/** 超时（单次尝试）：定位是高频前置动作，8s 没回来就先降级。 */
export const DEFAULT_TIMEOUT_MS = 8000;

/** SDK client 的最小接口（只用到 systemOne；测试可注入同形状的假 client）。 */
export interface JevClientLike {
  systemOne: (req: unknown, opts?: unknown) => Promise<{
    answers: Record<string, unknown>;
    usage?: { input_tokens?: number | null };
  }>;
}

export interface JevOptions {
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  /** 测试注入：覆盖 SDK 的 fetch（mock server 用），生产不传。 */
  fetchImpl?: typeof fetch;
  /** 测试注入：直接给一个 client（跳过动态 import 与构造）。 */
  clientFactory?: (cfg: {
    apiKey: string; baseURL: string; model: string; timeout: number; fetch?: typeof fetch;
  }) => Promise<JevClientLike>;
}

/** 环境变量里的 key（空串 = 没设）。 */
export function envApiKey(): string {
  return String(process.env[ENV_KEY] || '').trim();
}

export interface ApiKeyInfo {
  key: string;
  source: 'env' | 'db' | 'none';
}

/**
 * 解析生效的 key：环境变量优先，其次设置表里的明文。
 * 老数据的密文解不开（换过口令 / 删过密钥文件）会抛 BLOCKED——绝不静默当作没配。
 */
export async function resolveApiKey(): Promise<ApiKeyInfo> {
  const env = envApiKey();
  if (env) return { key: env, source: 'env' };
  const db = await readRouteApiKey();
  return db ? { key: db, source: 'db' } : { key: '', source: 'none' };
}

/** 同步版（测试与「入口先查一次」用）：只看环境变量。 */
export function readApiKey(): string {
  return envApiKey();
}

/** 缺 key 的唯一报错文案（服务入口与 ask 共用一份，避免两处提示漂移）。 */
export function missingKeyError(): Error {
  return badInput(
    'routeBackend=jev 需要 Jev 的 API key，但还没配。'
    + '\n  存进本机库设置表：nx-sk route key set sk-...（值写 - 则从 stdin 读）'
    + `\n  或临时用环境变量：PowerShell  $env:${ENV_KEY}="sk-..."　bash  export ${ENV_KEY}=sk-...`
    + '\n  不想联网：nx-sk setting set --set routeBackend=heuristic',
  );
}

/** 把 SDK 的错误映射成 fallback.reason。SDK 已经把 status 分类成子类，这里只做语义命名。 */
export function classifyError(err: unknown): JudgeError {
  const e = err as { name?: string; status?: number; message?: string; timeoutMs?: number };
  const msg = e && e.message ? e.message : String(err);
  if (e?.name === 'APITimeoutError') return new JudgeError('timeout', `Jev 请求超时（${e.timeoutMs ?? '?'}ms）`);
  if (e?.name === 'APIConnectionError') return new JudgeError('connection', msg);
  if (e?.name === 'APIUserAbortError') return new JudgeError('aborted', msg);
  if (e?.status === 402) return new JudgeError('http-402', `Jev 余额不足（402）：去 ${DEFAULT_BASE_URL}/pricing/ 充值，或改用 routeBackend=heuristic`);
  if (e?.status === 401 || e?.status === 403) return new JudgeError(`http-${e.status}`, `Jev 鉴权失败（${e.status}）：检查 key 是否有效（nx-sk route key set 重新存，或环境变量 ${ENV_KEY}）`);
  if (e?.status === 429) return new JudgeError('http-429', 'Jev 限流（429，120 次/分钟）');
  if (e?.status === 400 || e?.status === 422) return new JudgeError(`http-${e.status}`, `Jev 认为请求形状不对：${msg}`);
  if (typeof e?.status === 'number') return new JudgeError(`http-${e.status}`, msg);
  return new JudgeError('bad-shape', msg);
}

/** SDK 的 answers 只保证「形状对」，这里再收窄一次（外部 JSON 边界）。 */
export function probsOf(answer: unknown, candidates: string[]): ProbMap {
  const a = answer as { probabilities?: Record<string, unknown> } | null | undefined;
  const raw = a && a.probabilities && typeof a.probabilities === 'object' ? a.probabilities : {};
  const out: ProbMap = {};
  for (const id of candidates) {
    const n = Number((raw as Record<string, unknown>)[id]);
    out[id] = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  }
  return out;
}

/** 构造 SDK client（动态 import + 显式关压缩）。导出是为了测试能直接验「不会静态加载」。 */
export async function makeSdkClient(cfg: {
  apiKey: string; baseURL: string; model: string; timeout: number; fetch?: typeof fetch;
}): Promise<JevClientLike> {
  const sdk = await import('@typesafe-ai/sdk');
  const options: Record<string, unknown> = {
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL,
    defaultModel: cfg.model,
    timeout: cfg.timeout,
    compression: false,
    logLevel: 'off',
  };
  if (cfg.fetch) options.fetch = cfg.fetch;
  return new sdk.TypeSafeClient(options as never) as unknown as JevClientLike;
}

export function createJevJudge(q: string, opts: JevOptions): Judge {
  const timeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    name: 'jev',
    kind: 'probability',
    async ask(asks: Ask[]): Promise<AskResult[]> {
      const { key: apiKey } = await resolveApiKey();
      if (!apiKey) throw missingKeyError();
      const payload = toPayload(q, opts.model, asks.map((a) => ({
        question: a.question,
        instructions: a.instructions,
        criteria: Object.fromEntries(a.candidates.map((c) => [c.id, c.text])),
      })));

      let client: JevClientLike;
      try {
        client = opts.clientFactory
          ? await opts.clientFactory({ apiKey, baseURL: opts.baseUrl, model: opts.model, timeout, fetch: opts.fetchImpl })
          : await makeSdkClient({ apiKey, baseURL: opts.baseUrl, model: opts.model, timeout, fetch: opts.fetchImpl });
      } catch (err) {
        throw classifyError(err);
      }

      let res: Awaited<ReturnType<JevClientLike['systemOne']>>;
      try {
        res = await client.systemOne(payload, { timeout });
      } catch (err) {
        throw classifyError(err);
      }

      const answers = (res && res.answers) || {};
      const usage = (res && res.usage) || {};
      const per = asks.length > 0 ? Math.round((Number(usage.input_tokens) || 0) / asks.length) : 0;
      return asks.map((a) => ({
        probs: probsOf(answers[a.question], a.candidates.map((c) => c.id)),
        inputTokens: per,
      }));
    },
  };
}
