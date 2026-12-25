// entry.field-history：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.field-history',
  cli: ['entry', 'field-history'],
  http: ['GET', '/api/entries/:ref/fields/:key/history'],
  summary: '单个字段的历史版本（rev 倒序）与当前值；版本号用于 field-restore',
  args: [{ name: 'ref', required: false }],
  flags: {
          key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
          limit: { type: 'number', hint: '最多列多少版（默认 50，上限 500）' },
        },
  render: (d: Parameters<typeof service.renderFieldHistory>[0]) => service.renderFieldHistory(d)
});

export class EntryFieldHistoryAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getFieldHistory(ctx.ref, ctx.key, ctx);
  }
}
