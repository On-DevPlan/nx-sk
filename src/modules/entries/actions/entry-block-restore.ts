// entry.block-restore：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.block-restore',
  cli: ['entry', 'block-restore'],
  http: ['POST', '/api/entries/:ref/blocks/:key/restore'],
  summary: '把一个归档的块放回原处（值原样回来）',
  args: [{ name: 'ref', required: false }],
  flags: {
          key: { type: 'string', required: true, hint: '块 key' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderBlockRestore>[0]) => service.renderBlockRestore(d)
});

export class EntryBlockRestoreAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').restoreEntryBlock(ctx.ref, ctx);
  }
}
