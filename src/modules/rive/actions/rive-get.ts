// rive.get：rive 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RiveDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'rive.get',
  cli: ["rive","get"],
  http: ['GET', '/api/rive/asset'],
  summary: '读资产元信息，或 --out 导出原始文件',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（省略 = 当前风格）' },
    'out': { type: 'string', hint: '导出原始资产文件到这个路径' },
  },
  render: (d: unknown) => service.renderGet(d as Parameters<typeof service.renderGet>[0]),
});

export class RiveGetAction extends ActionBase<RiveDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').get(ctx);
  }
}
