// entry.history：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.history',
  cli: ['entry', 'history'],
  http: ['GET', '/api/entries/:ref/history'],
  summary: '一个条目的全字段变化时间线（按时间倒序，含旧值 → 新值与版本号）',
  args: [{ name: 'ref', required: false }],
  flags: {
          limit: { type: 'number', hint: '最多列多少条（默认 100，上限 500）' },
        },
  render: (d: Parameters<typeof service.renderEntryHistory>[0]) => service.renderEntryHistory(d)
});

export class EntryHistoryAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getEntryHistory(ctx.ref, ctx);
  }
}
