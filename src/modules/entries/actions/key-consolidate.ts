// key.consolidate：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as service from '../service.ts';

const spec = actionSpec({
  id: 'key.consolidate',
  cli: ['key', 'consolidate'],
  http: ['POST', '/api/keys/consolidate'],
  summary: '把旧的「一个密钥一个条目」合并进一个 keys 清单条目（幂等；先备份再跑）',
  flags: {
          entry: { type: 'string', hint: '显式指定承载条目（id 或标题），缺省自动选公共容器' },
          'dry-run': { type: 'boolean', hint: '只算不落盘，显示将要合并的数量' },
        },
  render: (d: Parameters<typeof service.renderKeyConsolidate>[0]) => service.renderKeyConsolidate(d)
});

export class KeyConsolidateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('service').keyConsolidate(ctx);
  }
}
