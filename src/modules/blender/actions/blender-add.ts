// blender.add：blender 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { BlenderDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'blender.add',
  cli: ["blender","add"],
  http: ['POST', '/api/blender/items'],
  summary: '新增资产项（可带 --file 写入首套风格；--dry-run 先演练）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（省略 = 当前风格）' },
    'label': { type: 'string', hint: '展示名' },
    'desc': { type: 'string', hint: '资产描述' },
    'tags': { type: 'array', hint: '标签，逗号分隔或重复给' },
    'file': { type: 'string', hint: '本地资产文件路径（rive 收 .riv，blender 收 .glb/.blend）' },
    'code': { type: 'string', hint: '已编码的资产引用 JSON（面板入口）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderAdd(d as Parameters<typeof service.renderAdd>[0]),
});

export class BlenderAddAction extends ActionBase<BlenderDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').add(ctx);
  }
}
