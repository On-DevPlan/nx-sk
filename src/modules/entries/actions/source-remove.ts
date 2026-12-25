// source.remove：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.remove',
  cli: ['source', 'remove'],
  http: ['DELETE', '/api/sources/:ref'],
  summary: '从资料袋里删掉一条（--id）。要删的 id 用 source get 看',
  args: ['ref'],
  flags: {
          id: { type: 'string', required: true, hint: '要删的那条资料的 id' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d)
});

export class SourceRemoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeSourceItem(ctx.ref, ctx);
  }
}
