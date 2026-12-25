// file.cleanup：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.cleanup',
  cli: ['file', 'cleanup'],
  http: ['POST', '/api/files/cleanup'],
  summary: '一键清理**未被任何条目引用**的附件（孤儿附件，物理原件一并删除，不可撤销）',
  flags: { 'dry-run': { type: 'boolean', hint: '只列出会删哪些，不真删' } },
  render: (d: Parameters<typeof service.renderFileCleanup>[0]) => service.renderFileCleanup(d)
});

export class FileCleanupAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').cleanupUnreferenced(ctx);
  }
}
