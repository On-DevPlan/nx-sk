// entry.fields：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'entry.fields',
  cli: ['entry', 'fields'],
  http: ['GET', '/api/entries/fields'],
  summary: '已知字段台账：列条目的实际字段结构（写入不受它限制，没见过的键会自动登记）',
  flags: { entry: { type: 'string', hint: '只看某一条（id 或标题）；缺省列全部条目' } },
  render: (d: Parameters<typeof service.renderFields>[0]) => service.renderFields(d)
});

export class EntryFieldsAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').fieldDictionary(ctx);
  }
}
