// html-hub.link：把演示/风格链接到本地文件组（html-hub 文件链接模式）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.link',
  cli: ['html-hub', 'link'],
  http: ['POST', '/api/html-hub/link'],
  summary: '把演示/风格链接到本地 HTML 文件组（单个 .html 或目录，导入到 ~/nx-sk/html-hub/；--dry-run 先演练）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格；不存在会自动新建）' },
    'file': { type: 'string', required: true, hint: '本地 html 文件或目录（也可给已在 ~/nx-sk/html-hub/ 里的相对路径）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderLink(d as Parameters<typeof service.renderLink>[0]),
});

export class HtmlHubLinkAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').linkStyle(ctx);
  }
}
