// entry.task-history：命令任务队列的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as tasks from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.task-history',
  cli: ['task', 'history'],
  http: ['GET', '/api/entries/:ref/task-history'],
  summary: '命令任务历史：按字段历史版本还原每条任务的提交 / 状态变化，并给出完成进度',
  args: [{ name: 'ref', required: false }],
  flags: {
        limit: { type: 'number', hint: '最多读多少版字段历史（默认 200，上限 500）' },
      },
  render: (d: unknown) => tasks.renderTaskHistory(d as Parameters<typeof tasks.renderTaskHistory>[0])
});

export class EntryTaskHistoryAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').getCommandHistory(ctx);
  }
}
