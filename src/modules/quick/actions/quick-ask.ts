// quick.ask：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { QuickDeps } from './deps.ts';
import type { ServerResponse } from 'node:http';
import * as service from '../service.ts';
import { serveAsk } from './_helpers.ts';

const spec = actionSpec({
  id: 'quick.ask',
  cli: ['quick', 'ask'],
  http: ['POST', '/api/quick/ask'],
  summary: '按提示词模板处理一段正文（HTTP 走 SSE 流式；CLI 打印完整文本；--dry-run 只算提示词不发请求）',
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
  serveRaw: (ctx: Record<string, unknown>, frame: { req: unknown; res: unknown; url: URL; transport: string }) => serveAsk(ctx, frame as { req: unknown; res: ServerResponse }),
  render: (d: Parameters<typeof service.renderQuickAsk>[0]) => service.renderQuickAsk(d)
});

export class QuickAskAction extends ActionBase<QuickDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').quickAsk(ctx);
  }
}
