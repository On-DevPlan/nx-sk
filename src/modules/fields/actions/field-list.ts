// field.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FieldsDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'field.list',
  cli: ['field', 'list'],
  http: ['GET', '/api/fields'],
  summary: '列出全部字段类型（定位短描述 + 专属子命令）与字段系统整体架构',
  flags: {},
  render: (d: ReturnType<typeof service.listFields>) => service.renderFieldList(d)
});

export class FieldListAction extends ActionBase<FieldsDeps> {
  @action(spec)
  override run(_ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listFields();
  }
}
