// quick.config：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { QuickDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'quick.config',
  cli: ['quick', 'config'],
  http: ['GET', '/api/quick/config'],
  summary: '看 quick 字段当前生效的平台 / 地址 / 模型（不含 key 明文）',
  flags: {},
  render: (d: Parameters<typeof service.renderQuickConfig>[0]) => service.renderQuickConfig(d)
});

export class QuickConfigAction extends ActionBase<QuickDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').quickConfig();
  }
}
