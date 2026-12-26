// blender.style-add：blender 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { BlenderDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'blender.style-add',
  cli: ["blender","style","add"],
  http: ['POST', '/api/blender/styles'],
  summary: '新增一套风格（可 --copy-from 复制当前）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（省略 = 当前风格）' },
    'copy-from': { type: 'string', hint: '复制哪套风格的资产引用' },
    'desc': { type: 'string', hint: '风格描述' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderStyle(d as Parameters<typeof service.renderStyle>[0]),
});

export class BlenderStyleAddAction extends ActionBase<BlenderDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addStyle(ctx);
  }
}
