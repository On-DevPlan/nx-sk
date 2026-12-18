# LLM 基础设施（`src/core/llm/`）

> 任务 #105 落地。quick 字段（`B13-快速响应`）的模型调用与「用户自己定义提示词」
> 这两件事收进一个按 DDD 分层的小目录，Jev（`src/modules/route/backends/jev.ts`）
> 的决策调用**不动**——它的 `systemOne` 不是聊天、错误 reason 已被 `route.test.mjs` 钉死。

## 为什么单独一层

quick 字段要的能力只有两条：**流式聊天**、**连接配置从设置表来**。
把它塞进 `route` 模块会让「按需求定位条目」和「快速响应」互相牵制；
放进 `quick` 模块又会让「换一家模型服务商」变成改业务代码。所以按依赖方向切三层：

```
domain/          types.ts        词汇与规则：ChatRequest / ChatEvent / LlmError / reasonOfStatus
application/     chat.ts         用例与端口：streamChat / collectChat；ChatModelPort / LlmConnectionPort
infrastructure/  ai-sdk.ts       唯一 import `ai` / `@ai-sdk/*` 的地方（动态 import）
                 settings-port.ts 设置表 → LlmConnection（环境变量优先）
index.ts         组装根           llmChat / llmComplete / createLlmDeps
```

依赖只许向下：`domain ← application ← infrastructure`，`index.ts` 认识全部三层。
`modules/quick` 只 import `core/llm/index.ts`，不碰内部文件。
`tests/unit/llm.test.mjs` 有一条源码级断言：**除 `infrastructure/ai-sdk.ts` 外任何文件都不许 import SDK**。

## 为什么用 SDK 而不是手写 HTTP

用户口径：「这部分你千万不要自己写，使用 sdk」。用官方 AI SDK：

| 包 | 作用 |
| --- | --- |
| `ai` | `streamText`：SSE 解析、增量拼装、错误分类、重试 |
| `@ai-sdk/openai-compatible` | OpenAI 官方与一切兼容 `/chat/completions` 的网关 |
| `@ai-sdk/anthropic` | Anthropic 原生协议 |

**动态 import**：SDK 依赖链不小，不用 quick 的人不该在启动时加载它——`loadSdk()` 在真正发请求时才 import。
不引 `generateObject` / `tool` / `experimental_output`：那要 zod（只是 peerDependency，本项目不装），
我们只取纯文本流。

## 端口与用例

```ts
interface ChatModelPort {
  stream(conn: LlmConnection, req: ChatRequest, opts: { signal?: AbortSignal }): AsyncIterable<ChatEvent>;
}
interface LlmConnectionPort {
  resolve(): Promise<LlmConnection>;
}
```

`streamChat(deps, req, opts)` 的语义（`application/chat.ts`）：

- 提示词为空 → 抛 `bad-shape`；
- **没有 key → 在发请求之前抛 `no-key`**（不浪费一次网络往返，也不静默降级）；
- 适配器吐 `error` 事件 → 转成抛出的 `LlmError`，调用方一处 catch 就够；
- 取消（signal aborted）→ 抛 `aborted`，面板据此把状态收成 error 而不是 done。

`collectChat` 只是把事件流收成一段文本（CLI 的非流式出口）。

## 连接：设置表 + 环境变量

`settings-port.ts` 把四个设置项映射成 `LlmConnection`：

| 设置项 | 作用 | 缺省 |
| --- | --- | --- |
| `llmProvider` | `openai-compatible` / `anthropic` | `openai-compatible` |
| `llmBaseUrl` | API 根 | 按平台给默认（OpenAI `https://api.openai.com/v1` / Anthropic `https://api.anthropic.com/v1`） |
| `llmModel` | 模型名（不做白名单） | 按平台给一个便宜的 |
| `llmApiKey` | key（明文，像配置文件里的 token） | 空 |

**环境变量 `NX_SK_LLM_API_KEY` 优先于设置表**——临时换 key 不必改库。
与 Jev 的 key 同一条纪律：都是 nx-sk **自己**用的凭据，住设置表；
条目里的「密钥」字段 / `key set` 清单是给**别的系统**取用的，两者不混。

## 错误分类

`reason` 是机器判据，`detail` 给人看；面板与 CLI 只认 `reason`，不解析错误文本。
`classifySdkError` 把 SDK 抛出的东西归到 `LlmErrorReason`：

| 现象 | reason |
| --- | --- |
| AbortError | `aborted` |
| TimeoutError / ETIMEDOUT | `timeout` |
| APIConnectionError / fetch failed / ECONNREFUSED… | `connection` |
| 401 / 402 / 403 / 404 / 429 / 其它 4xx / 5xx | `http-401` … `http-5xx` |
| 其余 | `bad-shape` |

`llmErrorMessage(err, conn)` 给用户一句能照做的中文（面板 toast 与 CLI stderr 共用，避免两处漂移）。

## 取消与超时

`createSdkModelPort` 自己拿 AbortController：

- 超时（默认 60s）→ `ctrl.abort(new LlmError('timeout', …))`；
- 外部 signal（面板点「停止」/ 浏览器关页面）→ `ctrl.abort(new LlmError('aborted', …))`；
- `guarded()` 在迭代器抛错时用 `ctrl.signal.reason` 还原「为什么中止」——
  SDK 只会抛一个笼统的 AbortError，reason 挂在 controller 上，别丢掉它。

## quick 的出口

- HTTP：`POST /api/quick/ask` 是 **raw action**，`serveRaw` 写 `text/event-stream`；
  帧是 `data: {type:'meta'|'delta'|'done'|'error', …}`，最后 `data: [DONE]`；
  `req.on('close')` → abort，`res.writableEnded` 兜住「别再写」。
- CLI：`quick ask` 走 `run` → `llmComplete`，收成完整文本打印；`--dry-run` 只算提示词不发请求。
- 生成**不写库**：面板拿到流之后自己决定何时把结果写回字段（完成即落盘一轮）。

## 加一家服务商

1. `domain/types.ts` 的 `LLM_PROVIDERS` / `DEFAULT_BASE_URLS` / `DEFAULT_MODELS` 各加一行；
2. `infrastructure/ai-sdk.ts` 的 `loadSdk()` 里加一个 provider 分支；
3. 设置页的 `llmProvider` 下拉会自动跟着 `LLM_PROVIDERS` 走。

其余层（application / modules / 面板）一行不用动。
