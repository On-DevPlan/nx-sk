// source.ensure：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.ensure',
  cli: ['source', 'ensure'],
  http: ['POST', '/api/sources/ensure'],
  summary: '给所有缺「原始资料」字段的条目补上——每个条目都该有乱入的地方',
  flags: {
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d)
});

export class SourceEnsureAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').ensureSourceFields(ctx);
  }
}
