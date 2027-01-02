// namespace.list：列出命名空间及条目数（CLI 与 HTTP 同源）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'namespace.list',
  cli: ['namespace', 'list'],
  http: ['GET', '/api/namespaces'],
  summary: '列出全部命名空间（含默认空间与每个空间的条目数；默认空间 = 全部条目）',
  flags: {},
  render: (d: Parameters<typeof service.renderNamespaceList>[0]) => service.renderNamespaceList(d)
});

export class NamespaceListAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listNamespaces();
  }
}
