// entry.move：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { TreeDeps } from './deps.ts';
import { json } from './_helpers.ts';

const spec = actionSpec({
  id: 'entry.move',
  cli: ['entry', 'move'],
  http: ['POST', '/api/entries/:ref/move'],
  summary: '移动条目：--parent 目标父条目（root = 根）；拒绝成环。--before / --after 指定插到哪个兄弟前/后（拖拽落点），否则移到末尾或 --sort 指定序号',
  args: ['ref'],
  flags: {
          parent: { type: 'string', hint: '目标父条目 id（root / 空 = 根）' },
          sort: { type: 'number', hint: '在兄弟节点中的顺序（缺省末尾）' },
          before: { type: 'string', hint: '插到这个兄弟的前面（与 --after 二选一）' },
          after: { type: 'string', hint: '插到这个兄弟的后面（与 --before 二选一）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: unknown) => json(d)
});

export class EntryMoveAction extends ActionBase<TreeDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').moveEntry(ctx.ref, ctx);
  }
}
