// entry.source：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as sourceCommands from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.source',
  cli: ['entry', 'source'],
  http: ['GET', '/api/entries/:ref/source-commands'],
  summary: '列原始资料里的命令条目（id / 状态 / 命令原文 / 上次结果）；默认全部状态，--status pending 只看待领取',
  args: ['ref'],
  flags: {
          status: { type: 'string', hint: 'draft / pending / done / failed / deleted / all（缺省 all）' },
        },
  render: (d: Parameters<typeof sourceCommands.renderSourceCommands>[0]) => sourceCommands.renderSourceCommands(d)
});

export class EntrySourceAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').listSourceCommands(ctx);
  }
}
