// source.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.get',
  cli: ['source', 'get'],
  http: ['GET', '/api/sources/:ref'],
  summary: '看某条目的资料袋明细（原始资料长什么样、附件在哪）',
  args: [{ name: 'ref', required: false }],
  flags: {},
  render: (d: Parameters<typeof service.renderSourceGet>[0]) => service.renderSourceGet(d)
});

export class SourceGetAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getSource(ctx.ref);
  }
}
