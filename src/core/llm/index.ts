// LLM 基础设施的**组装根**（composition root）。
//
// 把端口与适配器接在一起，对上层只暴露两件事：
//   · `llmChat(req, opts)`   —— 流式事件（面板 SSE 用）；
//   · `llmComplete(req)`     —— 收成一段文本（CLI / 非流式出口用）。
//
// 上层（modules / runtime）只 import 这个文件，不 import 任何 domain / infrastructure 内部文件。
// 换适配器（比如加一个本地 Ollama 直连）只改这里的一行。
import { collectChat, streamChat } from './application/chat.ts';
import type { ChatEvent, ChatRequest } from './domain/types.ts';
import { createSdkModelPort } from './infrastructure/ai-sdk.ts';
import type { SdkAdapterOptions } from './infrastructure/ai-sdk.ts';
import { createSettingsConnectionPort } from './infrastructure/settings-port.ts';

export { LlmError, llmErrorMessage } from './domain/types.ts';
export type { ChatEvent, ChatRequest, LlmConnection, LlmProvider } from './domain/types.ts';
export { classifySdkError, loadSdk } from './infrastructure/ai-sdk.ts';
export { connectionFromSettings, createSettingsConnectionPort, ENV_LLM_API_KEY, LLM_SETTING_KEYS } from './infrastructure/settings-port.ts';

/** 生产装配（设置表 + AI SDK）。测试可以只 import 用例并注入假端口。 */
export interface LlmDeps {
  model: ReturnType<typeof createSdkModelPort>;
  connection: ReturnType<typeof createSettingsConnectionPort>;
}

export function createLlmDeps(opts: SdkAdapterOptions = {}): LlmDeps {
  return { model: createSdkModelPort(opts), connection: createSettingsConnectionPort() };
}

/** 流式生成：按到达顺序吐事件（面板把 delta 写成 SSE）。 */
export function llmChat(req: ChatRequest, opts: { signal?: AbortSignal } = {}, deps = createLlmDeps()): AsyncIterable<ChatEvent> {
  return streamChat(deps, req, opts);
}

/** 一次性生成：把事件流收成完整文本（CLI 出口）。 */
export function llmComplete(req: ChatRequest, opts: { signal?: AbortSignal } = {}, deps = createLlmDeps()) {
  return collectChat(deps, req, opts);
}
