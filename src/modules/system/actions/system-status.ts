// system.status：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { SystemDeps } from './deps.ts';
import * as service from '../service.ts';
import { MAX_SCOPE_LIMIT } from '../../../core/status-context.ts';

const spec = actionSpec({
  id: 'system.status',
  cli: ['status'],
  http: ['GET', '/api/status'],
  summary: '库概览（agent 首选入口）：条目列表（含 desc，按设置截断）+ 该干什么的提示词（无默认条目，命令显式带条目）',
  flags: {
          // 单次覆盖设置里的条数上限；不给就用 settings.entryScopeLimit
          limit: { type: 'number', hint: `本次最多带多少条（1–${MAX_SCOPE_LIMIT}；缺省读设置）` },
        },
  render: (d: Parameters<typeof service.renderStatus>[0]) => service.renderStatus(d)
});

export class SystemStatusAction extends ActionBase<SystemDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').statusInfo(ctx);
  }
}
