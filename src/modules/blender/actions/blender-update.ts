// blender.update：blender 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { BlenderDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'blender.update',
  cli: ["blender","update"],
  http: ['POST', '/api/blender/update'],
  summary: '改资产名 / 展示名 / 描述 / 标签（--dry-run 先演练）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'to': { type: 'string', hint: '新资产名' },
    'label': { type: 'string', hint: '展示名' },
    'desc': { type: 'string', hint: '资产描述' },
    'tags': { type: 'array', hint: '标签，逗号分隔或重复给' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderUpdate(d as Parameters<typeof service.renderUpdate>[0]),
});

export class BlenderUpdateAction extends ActionBase<BlenderDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').update(ctx);
  }
}
