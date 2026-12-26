// html-hub.add：html-hub 的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.add',
  cli: ['html-hub', 'add'],
  http: ['POST', '/api/html-hub/demos'],
  summary: '新建HTML 原型库的演示（带第一套风格与源码；--file 走本地文件链接模式；--dry-run 先演练）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'label': { type: 'string', hint: '展示名（不给则用 --demo）' },
    'desc': { type: 'string', hint: '演示描述（一句话）' },
    'tags': { type: 'array', hint: '标签，逗号分隔或重复给' },
    'style-desc': { type: 'string', hint: '首套风格的描述' },
    'file': { type: 'string', hint: '本地 html 文件或目录（文件链接模式：导入到 ~/nx-sk/html-hub/ 并链接；与 --code-* 互斥）' },
    'code-html': { type: 'string', file: true, hint: 'HTML 源码（长内容写 @文件，或 - 读标准输入）' },
    'code-css': { type: 'string', file: true, hint: 'CSS 源码（长内容写 @文件，或 - 读标准输入）' },
    'code-js': { type: 'string', file: true, hint: 'JS 源码（长内容写 @文件，或 - 读标准输入）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderAdd(d as Parameters<typeof service.renderAdd>[0]),
});

export class HtmlHubAddAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addDemo(ctx);
  }
}
