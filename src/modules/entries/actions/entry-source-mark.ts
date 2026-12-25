// entry.source-mark：从 index.ts 迁移而来的装饰式 action（依赖经容器注入）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as sourceCommands from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.source-mark',
  cli: [['entry', 'source-mark'], ['task', 'mark']],
  http: ['POST', '/api/entries/:ref/source-commands/:item/mark'],
  summary: '把某条命令条目的执行状态写回（原文不改；结果单独记）。别名 task mark',
  args: ['ref', 'item'],
  flags: {
          status: { type: 'string', required: true, hint: 'draft / pending / done / failed / deleted' },
          result: { type: 'string', hint: '执行结果（可写错误原因）' },
          'dry-run': { type: 'boolean' },
        },
  render: (d: Parameters<typeof sourceCommands.renderSourceMark>[0]) => sourceCommands.renderSourceMark(d)
});

export class EntrySourceMarkAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').markSourceCommand(ctx);
  }
}
