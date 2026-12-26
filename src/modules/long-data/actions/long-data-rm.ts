// long-data.rm：删除一条长数据记录。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { LongDataDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'long-data.rm',
  cli: ['long-data', 'rm'],
  http: ['DELETE', '/api/long-data/:ref'],
  summary: '删除一条长数据记录（不可撤销；--dry-run 先演练）',
  args: ['ref'],
  flags: {
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderRemove(d as Parameters<typeof service.renderRemove>[0]),
});

export class LongDataRmAction extends ActionBase<LongDataDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return service.removeLongDataAction(ctx);
  }
}
