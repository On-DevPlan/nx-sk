// entry.block-remove：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.block-remove',
  cli: ['entry', 'block-remove'],
  http: ['DELETE', '/api/entries/:ref/blocks/:key'],
  summary: '删一个块：容器 → 子块提升一层；字段 → 归档（值保留，entry block-restore 找回）',
  args: ['ref'],
  flags: {
          key: { type: 'string', required: true, hint: '块 key' },
          set: { type: 'kv', hint: '先落盘的值（k=v；并块时把合并后的文本写到上一块）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderBlockRemove>[0]) => service.renderBlockRemove(d)
});

export class EntryBlockRemoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeEntryBlock(ctx.ref, ctx);
  }
}
