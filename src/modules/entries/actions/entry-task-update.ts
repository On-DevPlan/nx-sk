// entry.task-update：显式修改一条命令任务的原文（面板「编辑任务」同源）。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as tasks from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.task-update',
  cli: ['task', 'update'],
  http: ['PATCH', '/api/entries/:ref/source-commands/:item'],
  summary: '修改一条命令任务的原文（显式编辑；已执行 / 失败 / 软删的任务会回到待领取并清掉旧结果）',
  args: ['ref', 'item'],
  flags: {
    command: { type: 'string', required: true, hint: '新的命令原文（nx-sk CLI 写法，不必带 nx-sk 前缀）' },
    'dry-run': { type: 'boolean' },
  },
  render: (d: unknown) => tasks.renderTaskUpdate(d as Parameters<typeof tasks.renderTaskUpdate>[0]),
});

export class EntryTaskUpdateAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').updateSourceCommand(ctx);
  }
}
