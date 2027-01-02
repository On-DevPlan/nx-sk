// namespace.update：重命名 / 调整排序（内置默认空间不可改）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'namespace.update',
  cli: ['namespace', 'update'],
  http: ['PATCH', '/api/namespaces/:ref'],
  summary: '重命名或调整命名空间排序（内置默认空间不可改）',
  args: ['ref'],
  flags: {
    name: { type: 'string', hint: '新名称' },
    sort: { type: 'number', hint: '排序值' },
    'dry-run': { type: 'boolean' },
  },
  render: (d: Parameters<typeof service.renderNamespaceChange>[0]) => service.renderNamespaceChange(d)
});

export class NamespaceUpdateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateNamespace(ctx.ref, ctx);
  }
}
