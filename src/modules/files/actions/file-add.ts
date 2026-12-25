// file.add：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.add',
  cli: ['file', 'add'],
  http: ['POST', '/api/files'],
  summary: '导入附件：--path 本机路径默认移动（--copy 仅复制）；Web 上传走 content(base64)+name。同内容自动去重',
  flags: {
          path: { type: 'string', hint: '本机文件路径（默认把原件移动进库）' },
          content: { type: 'string', hint: 'base64 内容（Web 上传自动带，可为 data URL）' },
          name: { type: 'string', hint: '文件名（content 上传时必填）' },
          category: { type: 'string', enum: ['resume', 'avatar', 'transcript', 'certificate', 'document', 'other'] },
          copy: { type: 'boolean', hint: '只复制、保留原件（默认移动）' },
          tags: { type: 'array' },
          note: { type: 'string' },
          'dry-run': { type: 'boolean', hint: '只校验与计算落点，不移动、不写入' },
        },
  render: (d: Parameters<typeof service.renderFileChange>[0]) => service.renderFileChange(d)
});

export class FileAddAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').addFile(ctx);
  }
}
