// system.health：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SystemDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'system.health',
  cli: ['health'],
  http: ['GET', '/api/health'],
  summary: '存活与存储可达性检查',
  flags: {},
  render: (d: Parameters<typeof service.renderHealth>[0]) => service.renderHealth(d)
});

export class SystemHealthAction extends ActionBase<SystemDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').healthInfo();
  }
}
