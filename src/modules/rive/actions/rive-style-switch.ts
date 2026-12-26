// rive.style-switch：rive 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { RiveDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'rive.style-switch',
  cli: ["rive","style","switch"],
  http: ['POST', '/api/rive/style-active'],
  summary: '切换默认风格',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: '字段的 id 或名称（条目里只有一个时可省略）' },
    'item': { type: 'string', hint: '资产名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（省略 = 当前风格）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderStyle(d as Parameters<typeof service.renderStyle>[0]),
});

export class RiveStyleSwitchAction extends ActionBase<RiveDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').switchStyle(ctx);
  }
}
