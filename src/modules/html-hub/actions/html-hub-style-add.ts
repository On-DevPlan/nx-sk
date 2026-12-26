// html-hub.style.add：html-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.style.add',
  cli: ['html-hub', 'style', 'add'],
  http: ['POST', '/api/html-hub/styles'],
  summary: '给演示新增一套风格（--copy-from 复制现有风格，或直接给源码；用于多套原型风格对比）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'copy-from': { type: 'string', hint: '复制哪套现有风格的源码' },
    'desc': { type: 'string', hint: '风格描述（特征一句话）' },
    'code-html': { type: 'string', file: true, hint: 'HTML 源码（长内容写 @文件，或 - 读标准输入）' },
    'code-css': { type: 'string', file: true, hint: 'CSS 源码（长内容写 @文件，或 - 读标准输入）' },
    'code-js': { type: 'string', file: true, hint: 'JS 源码（长内容写 @文件，或 - 读标准输入）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderAddStyle(d as Parameters<typeof service.renderAddStyle>[0]),
});

export class HtmlHubStyleAddAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addStyle(ctx);
  }
}
