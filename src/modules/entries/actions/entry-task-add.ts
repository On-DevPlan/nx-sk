// entry.task-add：命令任务队列的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as tasks from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.task-add',
  cli: ['task', 'add'],
  http: ['POST', '/api/tasks'],
  summary: '输入一条命令任务（入袋）：返回 ack（条目 / 字段 / 资料 id / 回写命令），原文不改',
  args: ['ref'],
  flags: {
        command: { type: 'string', required: true, hint: '命令原文（nx-sk CLI 写法：entry add / entry add-field / entry update）' },
        status: { type: 'string', default: 'pending', hint: '入袋状态：pending（默认，待领取）或 draft（草稿）' },
        name: { type: 'string', hint: '可选：这条任务的名字（缺省从命令首行推断）' },
        'dry-run': { type: 'boolean' },
      },
  render: (d: unknown) => tasks.renderTaskAdd(d as Parameters<typeof tasks.renderTaskAdd>[0])
});

export class EntryTaskAddAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').addSourceCommand(ctx);
  }
}
