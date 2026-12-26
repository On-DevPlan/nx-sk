// html-hub.get：html-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.get',
  cli: ['html-hub', 'get'],
  http: ['GET', '/api/html-hub/demo'],
  summary: '读HTML 原型库：整份字段 / 一个演示（--demo）/ 一套风格的源码（--demo + --style）/ 整张卡片（--demo + --all-styles）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'all-styles': { type: 'boolean', hint: '读整张入口卡片：该演示下全部风格的源码与历史快照（面板点卡片时用）' },
  },
  render: (d: unknown) => service.renderGet(d as Parameters<typeof service.renderGet>[0]),
});

export class HtmlHubGetAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getHub(ctx);
  }
}
