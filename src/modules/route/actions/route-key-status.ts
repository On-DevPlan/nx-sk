// route.key.status：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RouteDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'route.key.status',
  cli: ['route', 'key', 'status'],
  http: ['GET', '/api/route/key'],
  summary: '查看 Jev API key 配没配、存在哪、实际生效的是设置表里的还是环境变量（不显示明文）',
  flags: {},
  render: (d: Parameters<typeof service.renderRouteKeyStatus>[0]) => service.renderRouteKeyStatus(d)
});

export class RouteKeyStatusAction extends ActionBase<RouteDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routeKeyStatus();
  }
}
