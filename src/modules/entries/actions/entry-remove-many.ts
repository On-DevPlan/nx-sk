// entry.remove-many：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.remove-many',
  cli: ['entry', 'remove-many'],
  http: ['POST', '/api/entries/remove-many'],
  summary: '批量删条目（ids 用逗号分隔）。找不到的跳过并报告；一个都找不到才报 NOT_FOUND',
  args: ['ids'],
  flags: {
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryRemoveMany>[0]) => service.renderEntryRemoveMany(d)
});

export class EntryRemoveManyAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeMany(ctx.ids, ctx);
  }
}
