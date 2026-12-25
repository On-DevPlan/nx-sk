// quick.history：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { QuickDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'quick.history',
  cli: ['quick', 'history'],
  http: ['GET', '/api/quick/history'],
  summary: '看某个 quick 字段的历史轮次（新的在前）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目' },
          field: { type: 'string', required: true, hint: '字段 id 或名称' },
          limit: { type: 'number', default: 20, hint: '最多几轮（1–200）' },
        },
  render: (d: Parameters<typeof service.renderQuickHistory>[0]) => service.renderQuickHistory(d)
});

export class QuickHistoryAction extends ActionBase<QuickDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').quickHistory(ctx);
  }
}
