// entry.block-move：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.block-move',
  cli: ['entry', 'block-move'],
  http: ['POST', '/api/entries/:ref/blocks/move'],
  summary: '把一个块（字段或容器）移到别处：换序 / 移入容器 / 回到根 / 并排（--side）。写结构树，不碰值',
  args: [{ name: 'ref', required: false }],
  flags: {
          key: { type: 'string', required: true, hint: '要移动的块 key（字段或容器）' },
          to: { type: 'string', hint: '目标容器 key；root 或空串 = 正文（根）' },
          before: { type: 'string', hint: '插到这个兄弟之前（缺省接尾）；--side 并排时它是锚点块' },
          side: { type: 'string', hint: 'left / right：落到锚点块的左侧/右侧并排（必要时自动包一层并列容器）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderBlockMove>[0]) => service.renderBlockMove(d)
});

export class EntryBlockMoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').moveEntryBlock(ctx.ref, ctx);
  }
}
