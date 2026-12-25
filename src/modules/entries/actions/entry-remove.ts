// entry.remove：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.remove',
  cli: ['entry', 'remove'],
  http: ['DELETE', '/api/entries/:ref'],
  summary: '删条目。目标不存在报 NOT_FOUND（不静默成功）；不会自动留快照，回滚只能靠自己做的整体备份',
  args: ['ref'],
  flags: {
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d)
});

export class EntryRemoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeEntry(ctx.ref, ctx);
  }
}
