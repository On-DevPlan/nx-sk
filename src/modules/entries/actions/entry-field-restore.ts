// entry.field-restore：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.field-restore',
  cli: ['entry', 'field-restore'],
  http: ['POST', '/api/entries/:ref/fields/:key/restore'],
  summary: '把字段恢复到某个历史版本：写回旧值并记一条 restore 历史（恢复也能再撤销）',
  args: ['ref'],
  flags: {
          key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
          rev: { type: 'number', required: true, hint: '目标版本号（entry field-history 里看）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderFieldRestore>[0]) => service.renderFieldRestore(d)
});

export class EntryFieldRestoreAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').restoreFieldVersion(ctx.ref, ctx.key, ctx);
  }
}
