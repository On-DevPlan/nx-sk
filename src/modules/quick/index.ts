// quick 模块（任务 #105）的装配：三个 action 都手写在 index.ts 里。
//
// 为什么不用 settings 那种装饰式 + 生成清单：quick 的三个 action 都不需要容器注入
// （service 是纯函数模块），手写对象最直接；生成清单那套是给「有依赖表、会继续加 action」
// 的模块用的，这里三个固定命令不值得多一层。
import type { ServerResponse } from 'node:http';
import * as service from './service.ts';
import { LlmError, llmErrorMessage } from '../../core/llm/index.ts';
import type { ChatEvent } from '../../core/llm/index.ts';

/** SSE 一帧。`data:` 后面跟 JSON，最后用 `[DONE]` 收尾（前端按它判断流结束）。 */
function sse(res: ServerResponse, payload: unknown): void {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/**
 * 把事件流写成 SSE。
 *
 * 三条必须自己拿捏的：
 *   1. **取消要真的停**：浏览器关页面 / 点「停止」时 req 会 close，把 signal 传给生成，
 *      否则请求会在后台一直跑、继续烧 token；
 *   2. **响应已结束就别再写**：中途报错与正常收尾可能都走到 finally，`writableEnded` 兜住；
 *   3. **错误也是 SSE 帧**：流已经开始（HTTP 200 已发出）后不能再改状态码，
 *      所以错误以 `{type:'error'}` 帧送达，前端据此把状态收成 error。
 */
async function serveAsk(ctx: Record<string, unknown>, frame: { req: unknown; res: ServerResponse }) {
  const res = frame.res;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const ctrl = new AbortController();
  const onClose = () => ctrl.abort(new LlmError('aborted', '连接已断开'));
  frame.req && (frame.req as { on?: (e: string, f: () => void) => void }).on?.('close', onClose);
  try {
    const { prepared, events, connection } = await service.quickStream(ctx as Parameters<typeof service.quickStream>[0], { signal: ctrl.signal });
    sse(res, { type: 'meta', provider: connection.provider, model: connection.model, hasPlaceholder: prepared.hasPlaceholder, prompt: prepared.prompt });
    for await (const ev of events as AsyncIterable<ChatEvent>) {
      if (ev.type === 'delta') sse(res, { type: 'delta', text: ev.text });
      else if (ev.type === 'done') sse(res, { type: 'done', text: ev.text, usage: ev.usage });
      else if (ev.type === 'error') sse(res, { type: 'error', reason: ev.error.reason, message: llmErrorMessage(ev.error) });
    }
  } catch (err) {
    const e = err instanceof LlmError ? err : new LlmError('bad-shape', (err as Error)?.message || String(err));
    sse(res, { type: 'error', reason: e.reason, message: llmErrorMessage(e) });
  } finally {
    frame.req && (frame.req as { off?: (e: string, f: () => void) => void }).off?.('close', onClose);
    if (!res.writableEnded) { res.write('data: [DONE]\n\n'); res.end(); }
  }
}

export default {
  id: 'quick',
  title: '快速响应',
  order: 640,
  actions: [
    {
      id: 'quick.ask',
      cli: ['quick', 'ask'],
      http: ['POST', '/api/quick/ask'],
      summary: '按提示词模板处理一段正文（HTTP 走 SSE 流式；CLI 打印完整文本；--dry-run 只算提示词不发请求）',
      // raw：HTTP 不走 JSON 包装，直接写 text/event-stream（面板边收边渲染）。
      raw: true,
      args: [],
      flags: {
        entry: { type: 'string', hint: '条目（给了就按字段值里的提示词模板；可省略 = 纯试跑）' },
        field: { type: 'string', hint: '字段 id 或名称（与 --entry 一起用）' },
        input: { type: 'string', hint: '要处理的正文（面板里是左边那栏）' },
        prompt: { type: 'string', hint: '覆盖提示词模板（不写则用字段值里存的）' },
        system: { type: 'string', hint: '追加的系统提示词' },
        temperature: { type: 'number', hint: '采样温度（0–2，不写用平台默认）' },
        'max-tokens': { type: 'number', hint: '最多生成多少 token' },
        'dry-run': { type: 'boolean', hint: '只算真正会发出去的提示词，不发请求' },
      },
      // run：CLI / 代理口（非 raw）用；raw 的 HTTP 走 serveRaw。
      run: (ctx: Parameters<typeof service.quickAsk>[0]) => service.quickAsk(ctx),
      serveRaw: (ctx: Record<string, unknown>, frame: { req: unknown; res: unknown; url: URL; transport: string }) => serveAsk(ctx, frame as { req: unknown; res: ServerResponse }),
      render: (d: Parameters<typeof service.renderQuickAsk>[0]) => service.renderQuickAsk(d),
    },
    {
      id: 'quick.history',
      cli: ['quick', 'history'],
      http: ['GET', '/api/quick/history'],
      summary: '看某个 quick 字段的历史轮次（新的在前）',
      flags: {
        entry: { type: 'string', required: true, hint: '条目' },
        field: { type: 'string', required: true, hint: '字段 id 或名称' },
        limit: { type: 'number', default: 20, hint: '最多几轮（1–200）' },
      },
      run: (ctx: Parameters<typeof service.quickHistory>[0]) => service.quickHistory(ctx),
      render: (d: Parameters<typeof service.renderQuickHistory>[0]) => service.renderQuickHistory(d),
    },
    {
      id: 'quick.config',
      cli: ['quick', 'config'],
      http: ['GET', '/api/quick/config'],
      summary: '看 quick 字段当前生效的平台 / 地址 / 模型（不含 key 明文）',
      flags: {},
      run: () => service.quickConfig(),
      render: (d: Parameters<typeof service.renderQuickConfig>[0]) => service.renderQuickConfig(d),
    },
  ],
};
