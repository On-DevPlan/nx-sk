// key.get：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'key.get',
  cli: ['key', 'get'],
  http: ['GET', '/api/keys/:name'],
  summary: '取一个密钥的值（默认原文；投屏/截图时加 --mask 打码）',
  args: ['name'],
  flags: {
          mask: { type: 'boolean' },
          entry: { type: 'string' },
        },
  render: (d: Parameters<typeof service.renderKeyGet>[0]) => service.renderKeyGet(d)
});

export class KeyGetAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keyGet(ctx.name, ctx);
  }
}
