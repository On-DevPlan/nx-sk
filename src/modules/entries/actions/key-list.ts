// key.list：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'key.list',
  cli: ['key', 'list'],
  http: ['GET', '/api/keys'],
  summary: '列出全部密钥（值默认原文，要打码加 --mask）',
  flags: {
          mask: { type: 'boolean' },
          entry: { type: 'string', hint: '指定承载密钥列表的条目（id 或标题），缺省自动选' },
        },
  render: (d: Parameters<typeof service.renderKeyList>[0]) => service.renderKeyList(d)
});

export class KeyListAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keyList(ctx);
  }
}
