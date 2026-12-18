// LLM 基础设施 · 基础设施层：**设置表驱动**的连接端口。
//
// 为什么放在 core 而不是 modules：core 不许 import modules（分层规则），
// 而连接配置就住在 `store.settings` 的四个键上。这里直接读 store，
// 与 settings 模块的读写入口是同一份数据（settings 模块只是那四行的类型化门面）。
//
// 优先级（与 Jev key 同一条纪律，用户口径「环境变量可以临时覆盖」）：
//   1. `NX_SK_LLM_API_KEY` —— 覆盖库里的值，适合临时换 key / CI；
//   2. 设置表 `llmApiKey` —— 日常用法。
// baseUrl / model / provider 没有环境变量覆盖：它们不是凭据，改了就该在设置里看得见。
import { loadStore } from '../../store.ts';
import { DEFAULT_BASE_URLS, DEFAULT_MODELS, isLlmProvider } from '../domain/types.ts';
import type { LlmConnection } from '../domain/types.ts';
import type { LlmConnectionPort } from '../application/chat.ts';

export const ENV_LLM_API_KEY = 'NX_SK_LLM_API_KEY';

/** 设置表里那四个键（面板设置页与 CLI 都按这几个名字读写）。 */
export const LLM_SETTING_KEYS = ['llmProvider', 'llmBaseUrl', 'llmModel', 'llmApiKey'] as const;

function envApiKey(): string {
  return String(process.env[ENV_LLM_API_KEY] || '').trim();
}

/**
 * 从一份设置快照解析出连接配置。
 *
 * 空值按平台补默认（baseUrl / model），provider 非法也归到 openai-compatible——
 * 读侧宽松是刻意的：库被手改坏时，面板要能打开并提示，而不是整页白屏。
 */
export function connectionFromSettings(settings: Record<string, unknown> | null | undefined): LlmConnection {
  const s = settings || {};
  const provider = isLlmProvider(s.llmProvider) ? s.llmProvider : 'openai-compatible';
  const baseUrl = String(s.llmBaseUrl || '').trim() || DEFAULT_BASE_URLS[provider];
  const model = String(s.llmModel || '').trim() || DEFAULT_MODELS[provider];
  const key = envApiKey() || String(s.llmApiKey || '').trim();
  return { provider, baseUrl, model, apiKey: key };
}

/** 设置表驱动的连接端口。 */
export function createSettingsConnectionPort(): LlmConnectionPort {
  return {
    async resolve() {
      const store = await loadStore();
      return connectionFromSettings(store.settings as unknown as Record<string, unknown>);
    },
  };
}
