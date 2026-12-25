// file.content：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.content',
  cli: ['file', 'content'],
  http: ['GET', '/api/files/:ref/content'],
  raw: true,
  summary: '取附件本体：浏览器内直接预览（?download=1 强制下载）；CLI 打印物理路径与链接',
  args: ['ref'],
  flags: { download: { type: 'boolean', hint: '强制下载而非内联预览' } },
  serveRaw: (ctx: { ref?: string; download?: boolean }, meta: { req: unknown; res: unknown; url: URL; transport: 'http' }) =>
    service.serveRaw(ctx, { res: meta.res as Parameters<typeof service.serveRaw>[1]['res'] }),
  render: (d: Parameters<typeof service.renderContent>[0]) => service.renderContent(d)
});

export class FileContentAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').contentInfo(ctx.ref, ctx);
  }
}
