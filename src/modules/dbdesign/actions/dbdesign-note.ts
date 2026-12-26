// dbdesign.note：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.note',
  cli: ['dbdesign', 'note'],
  http: ['POST', '/api/dbdesign/notes'],
  summary: '往表 / 列上追加一条评论（默认写用户评论 notes；--ai 写 AI 评论 aiNotes）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          text: { type: 'string', required: true, hint: '评论内容' },
          table: { type: 'string', hint: '挂在哪张表上（表 id；不给 = 整张设计）' },
          column: { type: 'string', hint: '挂在哪一列上（列 id；需同时给 --table）' },
          ai: { type: 'boolean', hint: '写成 AI 评论（aiNotes，单独的 JSON 字段）；不给 = 用户评论（notes）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderAddNote>[0]) => service.renderAddNote(d)
});

export class DbdesignNoteAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addNote(ctx);
  }
}
