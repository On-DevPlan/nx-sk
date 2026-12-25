// system.bootstrap：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SystemDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'system.bootstrap',
  cli: ['bootstrap'],
  http: ['GET', '/api/bootstrap'],
  summary: '一次性拿齐上下文：版本 / 存储路径 / 字段类型 / 设置 / 命令表',
  flags: {},
  render: (d: Parameters<typeof service.renderBootstrap>[0]) => service.renderBootstrap(d)
});

export class SystemBootstrapAction extends ActionBase<SystemDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').bootstrapInfo();
  }
}
