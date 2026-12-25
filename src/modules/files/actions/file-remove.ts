// file.remove：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.remove',
  cli: ['file', 'remove'],
  http: ['DELETE', '/api/files/:ref'],
  summary: '删附件（连物理原件一起删）；写前自动留台账快照。要保留原件请用 file restore',
  args: ['ref'],
  flags: { 'dry-run': { type: 'boolean' } },
  render: (d: Parameters<typeof service.renderFileChange>[0]) => service.renderFileChange(d)
});

export class FileRemoveAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').removeFile(ctx.ref, ctx);
  }
}
