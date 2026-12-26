// blender.put：blender 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { BlenderDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'blender.put',
  cli: ["blender","put"],
  http: ['POST', '/api/blender/file'],
  summary: '替换资产引用（--file 或 --code），改动前自动进编辑历史',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（省略 = 当前风格）' },
    'file': { type: 'string', hint: '本地资产文件路径（rive 收 .riv，blender 收 .glb/.blend）' },
    'code': { type: 'string', hint: '已编码的资产引用 JSON（面板入口）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderPut(d as Parameters<typeof service.renderPut>[0]),
});

export class BlenderPutAction extends ActionBase<BlenderDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').put(ctx);
  }
}
