// dbdesign.set：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.set',
  cli: ['dbdesign', 'set'],
  http: ['PUT', '/api/dbdesign'],
  summary: '整份写入设计（表 / 列 / 外键 / 用户评论 notes / AI 评论 aiNotes）。--keep-notes 保留旧评论并分别合并两类评论',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          data: { type: 'json', hint: '整份设计 JSON，或 @file.json' },
          dialect: { type: 'string', enum: ['postgresql', 'mysql'], hint: '导出方言（不给则沿用值里的）' },
          'keep-notes': { type: 'boolean', hint: '把旧评论接在新评论后面（按 id 去重）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSet>[0]) => service.renderSet(d)
});

export class DbdesignSetAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').setDesign(ctx);
  }
}
