// route.key.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RouteDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'route.key.get',
  cli: ['route', 'key', 'get'],
  http: ['GET', '/api/route/key/value'],
  summary: '回显 Jev 的 API key（默认原文；投屏/截图时加 --mask 打码）',
  flags: {
          mask: { type: 'boolean', hint: '打码显示（默认给明文）' },
        },
  render: (d: Parameters<typeof service.renderRouteKeyGet>[0]) => service.renderRouteKeyGet(d)
});

export class RouteKeyGetAction extends ActionBase<RouteDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routeKeyGet(ctx);
  }
}
