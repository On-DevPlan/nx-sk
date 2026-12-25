// quick 模块 action 用到的内部辅助（从原 index.ts 抽出）。
import type { ServerResponse } from 'node:http';
import * as service from '../service.ts';
import { LlmError, llmErrorMessage } from '../../../core/llm/index.ts';
import type { ChatEvent } from '../../../core/llm/index.ts';

export function sse(res: ServerResponse, payload: unknown): void {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function serveAsk(ctx: Record<string, unknown>, frame: { req: unknown; res: ServerResponse }) {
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
