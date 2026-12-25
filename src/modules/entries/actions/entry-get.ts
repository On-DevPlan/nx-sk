// entry.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.get',
  cli: ['entry', 'get'],
  http: ['GET', '/api/entries/:ref'],
  summary: '读单条（id 或条目名都接受；省略 = 默认条目）；密文字段默认原文，--mask 才打码',
  args: [{ name: 'ref', required: false }],
  flags: {
          mask: { type: 'boolean', hint: '密文字段打码显示（投屏/截图时用）' },
        },
  render: (d: Parameters<typeof service.renderEntryGet>[0]) => service.renderEntryGet(d)
});

export class EntryGetAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getEntry(ctx.ref, ctx);
  }
}
