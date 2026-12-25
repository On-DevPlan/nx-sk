// entry.tree：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { TreeDeps } from './deps.ts';
import { json } from './_helpers.ts';

const spec = actionSpec({
  id: 'entry.tree',
  cli: ['entry', 'tree'],
  http: ['GET', '/api/tree'],
  summary: '左侧目录树（条目父子关系；有子条目就是文件夹）。扁平节点列表，按 parent/sort 深度优先',
  flags: {
          parent: { type: 'string', hint: '只看某个父条目的子树（root = 根）' },
          depth: { type: 'number', hint: '最多下钻几层（缺省全部）' },
        },
  render: (d: unknown) => json(d)
});

export class EntryTreeAction extends ActionBase<TreeDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').treeView(ctx);
  }
}
