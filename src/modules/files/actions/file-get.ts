// file.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.get',
  cli: ['file', 'get'],
  http: ['GET', '/api/files/:ref'],
  summary: '读单个附件的台账：物理路径、链接、被哪些条目/字段引用、原始位置、标签、备注',
  args: ['ref'],
  render: (d: Parameters<typeof service.renderFileGet>[0]) => service.renderFileGet(d)
});

export class FileGetAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').getFile(ctx.ref);
  }
}
