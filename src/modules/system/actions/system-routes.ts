// system.routes：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SystemDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'system.routes',
  cli: ['routes'],
  http: ['GET', '/api/routes'],
  summary: '命令与 HTTP 路由的双向对照表',
  flags: {
          // 读命令的过滤 flag 一律不带 default：「不传」本身代表「全部」
          module: { type: 'string', hint: '模块 id 或命令组' },
          http: { type: 'string', hint: '"POST /api/entries" 形式的路由' },
        },
  render: (d: Parameters<typeof service.renderRoutes>[0]) => service.renderRoutes(d)
});

export class SystemRoutesAction extends ActionBase<SystemDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').routesInfo(ctx);
  }
}
