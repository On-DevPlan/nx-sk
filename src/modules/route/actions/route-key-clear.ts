// route.key.clear：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RouteDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'route.key.clear',
  cli: ['route', 'key', 'clear'],
  http: ['DELETE', '/api/route/key'],
  summary: '删除设置表里保存的 Jev API key（不影响环境变量）',
  flags: { 'dry-run': { type: 'boolean' } },
  render: (d: Parameters<typeof service.renderRouteKeyClear>[0]) => service.renderRouteKeyClear(d)
});

export class RouteKeyClearAction extends ActionBase<RouteDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routeKeyClear(ctx);
  }
}
