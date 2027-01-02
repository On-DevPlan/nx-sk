// namespace.add：新建命名空间（可选 --add-entries 建完即把若干条目加入为成员）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'namespace.add',
  cli: ['namespace', 'add'],
  http: ['POST', '/api/namespaces'],
  summary: '新建命名空间；--add-entries 可把若干条目一次加入为该空间的成员（条目仍在默认空间）',
  flags: {
    name: { type: 'string', hint: '命名空间名（必填，最长 60 字）' },
    sort: { type: 'number', hint: '排序值（缺省 = 追加到末尾）' },
    'add-entries': { type: 'array', hint: '建完即加入为成员的条目 id，逗号分隔' },
    'move-entries': { type: 'array', hint: '【已废弃】命名空间不再是唯一归属——请改用 --add-entries' },
    'dry-run': { type: 'boolean' },
  },
  render: (d: Parameters<typeof service.renderNamespaceChange>[0]) => service.renderNamespaceChange(d)
});

export class NamespaceAddAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addNamespace(ctx);
  }
}
