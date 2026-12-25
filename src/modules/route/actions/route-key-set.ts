// route.key.set：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RouteDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'route.key.set',
  cli: ['route', 'key', 'set'],
  http: ['PUT', '/api/route/key'],
  summary: '保存 Jev 的 API key（明文存本机库设置表 settings.routeApiKey；环境变量 JEVMODEL_API_KEY 优先于它）',
  args: [{ name: 'value', required: false }],
  flags: {
          value: { type: 'string', hint: 'key 的另一种给法（值以 - 开头时用 --value=<值>）；写 - 从 stdin 读' },
          'dry-run': { type: 'boolean', hint: '只校验参数，不落盘' },
        },
  render: (d: Parameters<typeof service.renderRouteKeySet>[0]) => service.renderRouteKeySet(d)
});

export class RouteKeySetAction extends ActionBase<RouteDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routeKeySet(ctx);
  }
}
