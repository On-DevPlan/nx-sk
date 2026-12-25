// key.remove：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'key.remove',
  cli: ['key', 'remove'],
  http: ['DELETE', '/api/keys/:name'],
  summary: '删一个密钥（只删清单里的一行，不删承载它的条目）',
  args: ['name'],
  flags: {
          entry: { type: 'string' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof service.renderKeyRemove>[0]) => service.renderKeyRemove(d)
});

export class KeyRemoveAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keyRemove(ctx.name, ctx);
  }
}
