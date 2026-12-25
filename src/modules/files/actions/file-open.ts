// file.open：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { FilesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'file.open',
  cli: ['file', 'open'],
  http: null,
  summary: '用系统默认程序打开附件原件',
  args: ['ref'],
  render: (d: Parameters<typeof service.renderOpen>[0]) => service.renderOpen(d)
});

export class FileOpenAction extends ActionBase<FilesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').openFileAction(ctx.ref);
  }
}
