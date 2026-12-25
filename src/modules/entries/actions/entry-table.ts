// entry.table：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.table',
  cli: ['entry', 'table'],
  http: ['GET', '/api/tables/:ref'],
  summary: '看一个表格字段的现值：表头、数据、计算列与统计行（合计/平均/计数）。只读，公式现算',
  args: [{ name: 'ref', required: false }],
  flags: {
          field: { type: 'string', hint: '表格字段（key 或中文标签）；条目里只有一个表格时可不填' },
          mask: { type: 'boolean', hint: '密文列打码显示' },
        },
  render: (d: Parameters<typeof service.renderTable>[0]) => service.renderTable(d)
});

export class EntryTableAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getTable(ctx.ref, ctx);
  }
}
