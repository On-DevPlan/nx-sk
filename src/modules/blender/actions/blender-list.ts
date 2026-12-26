// blender.list：blender 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { BlenderDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'blender.list',
  cli: ["blender","list"],
  http: ['GET', '/api/blender'],
  summary: '列出{k}资产与风格元信息（不含 base64）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'search': { type: 'string', hint: '按名称/标签筛选' },
    'tag': { type: 'array', hint: '标签，逗号分隔或重复给' },
  },
  render: (d: unknown) => service.renderList(d as Parameters<typeof service.renderList>[0]),
});

export class BlenderListAction extends ActionBase<BlenderDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').list(ctx);
  }
}
