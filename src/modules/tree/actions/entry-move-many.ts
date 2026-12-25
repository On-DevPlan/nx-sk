// entry.move-many：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { TreeDeps } from './deps.ts';
import { json } from './_helpers.ts';

const spec = actionSpec({
  id: 'entry.move-many',
  cli: ['entry', 'move-many'],
  http: ['POST', '/api/entries/move-many'],
  summary: '批量移动条目到同一父级（多选拖拽）。ids 逗号分隔；拒绝成环',
  args: ['ids'],
  flags: { parent: { type: 'string' }, 'dry-run': { type: 'boolean' } },
  render: (d: unknown) => json(d)
});

export class EntryMoveManyAction extends ActionBase<TreeDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').moveMany(ctx.ids, ctx);
  }
}
