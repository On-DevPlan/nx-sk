// source.update：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'source.update',
  cli: ['source', 'update'],
  http: ['PATCH', '/api/sources/:ref'],
  summary: '改袋里某一条的元信息（--name / --note / --mapped 整理去向）。正文不改写——改内容 = 删掉重加',
  args: [{ name: 'ref', required: false }],
  flags: {
          id: { type: 'string', required: true, hint: '要改的那条资料的 id' },
          name: { type: 'string', hint: '新名字' },
          note: { type: 'string', hint: '备注' },
          mapped: { type: 'array', hint: '这条资料已被同步到哪些字段 key（逗号分隔）' },
          at: { type: 'string', hint: '资料自身的时间（改这个会改变「以新的为准」的判定）' },
          superseded: { type: 'boolean', hint: '标记为已被取代（留痕，不删）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d)
});

export class SourceUpdateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateSourceItem(ctx.ref, ctx);
  }
}
