// source.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.list',
  cli: ['source', 'list'],
  http: ['GET', '/api/sources'],
  summary: '各条目的原始资料袋概况：多少条目有袋、袋里多少条资料',
  flags: {},
  render: (d: Parameters<typeof service.renderSourceList>[0]) => service.renderSourceList(d)
});

export class SourceListAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listSource();
  }
}
