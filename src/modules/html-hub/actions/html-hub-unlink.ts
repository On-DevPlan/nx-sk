// html-hub.unlink：把文件链接模式的风格转回内联（源码写回 JSON slots）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.unlink',
  cli: ['html-hub', 'unlink'],
  http: ['POST', '/api/html-hub/unlink'],
  summary: '把文件链接模式的风格转回内联（当前文件内容写进字段 JSON 的 slots；--dry-run 先演练）',
  flags: {
    'entry': { type: 'string', required: true, hint: '条目 id 或名称（必填）' },
    'field': { type: 'string', hint: 'hub 字段的 id 或名称（条目里只有一个时可省略）' },
    'demo': { type: 'string', hint: '演示名（name 或 label）' },
    'style': { type: 'string', hint: '风格名（可省略 = 当前风格）' },
    'dry-run': { type: 'boolean', hint: '试运行：只报告将发生什么，不落盘' },
  },
  render: (d: unknown) => service.renderUnlink(d as Parameters<typeof service.renderUnlink>[0]),
});

export class HtmlHubUnlinkAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').unlinkStyle(ctx);
  }
}
