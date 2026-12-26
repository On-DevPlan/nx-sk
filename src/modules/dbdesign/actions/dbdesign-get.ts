// dbdesign.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { DbdesignDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'dbdesign.get',
  cli: ['dbdesign', 'get'],
  http: ['GET', '/api/dbdesign'],
  summary: '读一份数据库设计：表 / 列 / 外键 / 用户评论（notes）+ AI 评论（aiNotes）+ 问题清单（--table / --column 只看某个范围，--note 只看一条）',
  flags: {
          entry: { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
          field: { type: 'string', required: true, hint: 'dbdesign 字段的 id 或名称' },
          table: { type: 'string', hint: '只看这张表上的评论（表 id）' },
          column: { type: 'string', hint: '只看这一列上的评论（列 id；需同时给 --table）' },
          note: { type: 'string', hint: '只看这一条评论（评论 id；面板「复制给 AI」拼的就是它）' },
        },
  render: (d: Parameters<typeof service.renderGet>[0]) => service.renderGet(d)
});

export class DbdesignGetAction extends ActionBase<DbdesignDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getDesign(ctx);
  }
}
