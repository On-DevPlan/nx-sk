// entry.context：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { TreeDeps } from './deps.ts';
import { json } from './_helpers.ts';

const spec = actionSpec({
  id: 'entry.context',
  cli: ['entry', 'context'],
  http: ['GET', '/api/entries/:ref/context'],
  summary: '一条条目的树上下文：祖先链 + 直接子条目（agent 读层级关系用；省略 ref = 默认条目）',
  args: [{ name: 'ref', required: false }],
  flags: {},
  render: (d: unknown) => json(d)
});

export class EntryContextAction extends ActionBase<TreeDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').entryContext(ctx.ref);
  }
}
