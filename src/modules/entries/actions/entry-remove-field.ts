// entry.remove-field：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.remove-field',
  cli: ['entry', 'remove-field'],
  http: ['DELETE', '/api/entries/:ref/fields/:key'],
  summary: '从单条条目移除字段：结构字段=脱离（值保留，--restore 找回，不影响其他条目）；扩展字段=硬删（值一并删，不可恢复）；内置「原始资料」不给删',
  args: ['ref'],
  flags: {
          key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
          restore: { type: 'boolean', hint: '把已脱离的结构字段恢复到本条目（值原样回来）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderEntryRemoveField>[0]) => service.renderEntryRemoveField(d)
});

export class EntryRemoveFieldAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeEntryField(ctx.ref, ctx);
  }
}
