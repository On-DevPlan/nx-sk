// long-data.get：按 `long-data:<id>` 取一条长数据记录。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { LongDataDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'long-data.get',
  cli: ['long-data', 'get'],
  http: ['GET', '/api/long-data/:ref'],
  summary: '按定位符 long-data:<id> 取一条长数据记录（value + ext + 归属字段值行 id）',
  args: ['ref'],
  flags: {
    'meta-only': { type: 'boolean', hint: '只返回元信息（ext / 字节数），不返回 value' },
  },
  render: (d: unknown) => service.renderGet(d as Parameters<typeof service.renderGet>[0]),
});

export class LongDataGetAction extends ActionBase<LongDataDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return service.getLongDataAction(ctx);
  }
}
