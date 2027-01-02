// namespace.remove：删除命名空间（只删它的成员行，条目本身不删、仍在默认空间可见）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'namespace.remove',
  cli: ['namespace', 'remove'],
  http: ['DELETE', '/api/namespaces/:ref'],
  summary: '删除命名空间（只删它的成员行：条目本身不删，仍在默认空间可见；默认空间不可删）',
  args: ['ref'],
  flags: {
    'dry-run': { type: 'boolean' },
  },
  render: (d: Parameters<typeof service.renderNamespaceChange>[0]) => service.renderNamespaceChange(d)
});

export class NamespaceRemoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeNamespace(ctx.ref);
  }
}
