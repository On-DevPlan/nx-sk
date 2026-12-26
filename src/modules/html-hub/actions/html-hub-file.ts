// html-hub.file：查看/读取文件链接模式下的本地文件（HTTP 原样流，供预览 iframe 与相对资源加载）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { HtmlHubDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'html-hub.file',
  cli: ['html-hub', 'file'],
  http: ['GET', '/api/html-hub/files/:path*'],
  raw: true,
  args: ['path'],
  summary: '查看/读取 html-hub 文件链接模式下的本地文件（HTTP 原样流，供预览 iframe 与相对资源加载）',
  serveRaw: (ctx: { path?: string }, meta: { req: unknown; res: unknown; url: URL; transport: 'http' }) =>
    service.serveHubFile(ctx.path, meta.res as Parameters<typeof service.serveHubFile>[1]),
  render: (d: unknown) => service.renderHubFile(d as Parameters<typeof service.renderHubFile>[0]),
});

export class HtmlHubFileAction extends ActionBase<HtmlHubDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').hubFileInfo(ctx.path);
  }
}
