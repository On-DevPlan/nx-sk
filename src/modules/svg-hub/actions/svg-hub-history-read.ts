// svg-hub.history.read：svg-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SvgHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'svg-hub.history.read',
  cli: ['svg-hub', 'history', 'read'],
  http: ['GET', '/api/svg-hub/history-entry'],
  summary: '读取某条历史快照的源码（--snapshot 给快照 id）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'snapshot': { type: 'string', required: true, hint: '历史快照 id' },
  },
  render: (d: unknown) => service.renderHistoryRead(d as Parameters<typeof service.renderHistoryRead>[0]),
});

export class SvgHubHistoryReadAction extends ActionBase<SvgHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').historyRead(ctx);
  }
}
