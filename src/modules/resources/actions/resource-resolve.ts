// resource.resolve：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { ResourcesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'resource.resolve',
  cli: ['resource', 'resolve'],
  http: ['GET', '/api/resources/resolve'],
  summary: '解析一个定位符（nx-sk://entry|field|file/… 或 http(s)://… / file://…）：返回指向资源的存在性与摘要；字段值默认打码，--reveal 出原文',
  args: ['loc'],
  flags: { reveal: { type: 'boolean', hint: '密文值解密出原文（默认打码）' } },
  render: (d: Parameters<typeof service.renderResourceResolve>[0]) => service.renderResourceResolve(d)
});

export class ResourceResolveAction extends ActionBase<ResourcesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').resolveLocator(ctx.loc, ctx);
  }
}
