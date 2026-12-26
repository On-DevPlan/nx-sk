// html-hub.list：html-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.list',
  cli: ['html-hub', 'list'],
  http: ['GET', '/api/html-hub'],
  summary: '列出HTML 原型库里的演示（名称 / 标签 / 风格数；可按 --search / --tag 筛选）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'search': { type: 'string', hint: '关键词（名称 / 展示名 / 描述 / 标签）' },
    'tag': { type: 'array', hint: '按标签筛选（全部命中），可重复' },
  },
  render: (d: unknown) => service.renderList(d as Parameters<typeof service.renderList>[0]),
});

export class HtmlHubListAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').listDemos(ctx);
  }
}
