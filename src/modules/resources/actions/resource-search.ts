// resource.search：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { ResourcesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'resource.search',
  cli: ['resource', 'search'],
  http: ['GET', '/api/resources/search'],
  summary: '跨全部内部资源搜（条目/字段/附件），每项返回 locator 与摘要——reference 引用字段与面板搜索的共用后端',
  flags: {
          q: { type: 'string', hint: '关键字（条目/字段/附件的名称类文本）' },
          kind: { type: 'string', enum: ['entry', 'field', 'file'], hint: '只看某一类' },
          scope: { type: 'string', enum: ['reference', 'debug'], hint: 'reference 引用面板口径：只出条目/条目-字段/附件（debug 为旧名，仍收）' },
        },
  render: (d: Parameters<typeof service.renderResourceSearch>[0]) => service.renderResourceSearch(d)
});

export class ResourceSearchAction extends ActionBase<ResourcesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').searchResources(ctx);
  }
}
