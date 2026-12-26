// html-hub.update：html-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.update',
  cli: ['html-hub', 'update'],
  http: ['POST', '/api/html-hub/update'],
  summary: '改HTML 原型库的演示信息：--to 改演示名，--label / --desc / --tags 改展示信息',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'to': { type: 'string', hint: '新的演示名' },
    'label': { type: 'string', hint: '新的展示名（空串 = 清除）' },
    'desc': { type: 'string', hint: '新的描述（空串 = 清除）' },
    'tags': { type: 'array', hint: '新的标签（整体替换）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderUpdate(d as Parameters<typeof service.renderUpdate>[0]),
});

export class HtmlHubUpdateAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateDemo(ctx);
  }
}
