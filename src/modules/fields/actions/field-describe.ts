// field.describe：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FieldsDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'field.describe',
  cli: ['field', 'describe'],
  http: ['GET', '/api/fields/describe'],
  summary: '解释一个字段类型：短描述 + 长描述（完整字段手册）+ 专属子命令 + 三层落点；省略类型 = 字段系统总览',
  args: [{ name: 'type', required: false }],
  flags: {
          type: { type: 'string', hint: '字段类型（如 table / dbdesign / html-hub）；也可直接写位置参数' },
        },
  render: (d: Record<string, unknown>) => (
          d.overview
            ? service.renderFieldList(d as unknown as ReturnType<typeof service.listFields>)
            : service.renderFieldDescribe(d as unknown as ReturnType<typeof service.describeField>)
        )
});

export class FieldDescribeAction extends ActionBase<FieldsDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return (ctx.type
            ? this.deps.get('service').describeField(ctx.type)
            : { overview: true, ...this.deps.get('service').listFields() });
  }
}
