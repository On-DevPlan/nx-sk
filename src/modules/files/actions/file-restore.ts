// file.restore：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.restore',
  cli: ['file', 'restore'],
  http: ['POST', '/api/files/:ref/restore'],
  summary: '可逆操作：把附件移回原始位置并撤销台账（--copy 只导出副本、库中保留；--to 指定目录）',
  args: ['ref'],
  flags: {
          to: { type: 'string', hint: '目标目录（Web 上传件无原始位置时必填）' },
          copy: { type: 'boolean', hint: '只导出副本，库中保留原件与台账' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderFileChange>[0]) => service.renderFileChange(d)
});

export class FileRestoreAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').restoreFileAction(ctx.ref, ctx);
  }
}
