// long-data.list：列出长数据记录（可按归属字段值行分批 / 分页；默认不返回 value）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { LongDataDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'long-data.list',
  cli: ['long-data', 'list'],
  http: ['GET', '/api/long-data'],
  summary: '列出长数据记录（默认只出元信息；可按字段值行 field-data-id 分批与 limit/offset 分页）',
  flags: {
    'field-data-id': { type: 'string', hint: '只看归属这个字段值行（field_data.id）的记录' },
    limit: { type: 'number', hint: '每页数量（缺省 = 全部）' },
    offset: { type: 'number', hint: '从第几条开始（分页用）' },
    'include-value': { type: 'boolean', hint: '连 value 一起返回（默认只出 ext / bytes）' },
  },
  render: (d: unknown) => service.renderList(d as Parameters<typeof service.renderList>[0]),
});

export class LongDataListAction extends ActionBase<LongDataDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return service.listLongDataAction(ctx);
  }
}
