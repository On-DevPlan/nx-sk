// file.update：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.update',
  cli: ['file', 'update'],
  http: ['PATCH', '/api/files/:ref'],
  summary: '改附件：名称、分类（物理文件随之移动）、标签、备注',
  args: ['ref'],
  flags: {
          name: { type: 'string' },
          category: { type: 'string', enum: ['resume', 'avatar', 'transcript', 'certificate', 'document', 'other'] },
          tags: { type: 'array' },
          note: { type: 'string' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderFileChange>[0]) => service.renderFileChange(d)
});

export class FileUpdateAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').updateFile(ctx.ref, ctx);
  }
}
