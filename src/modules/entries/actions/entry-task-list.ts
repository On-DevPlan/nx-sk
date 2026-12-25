// entry.task-list：命令任务队列的装饰式 action。
import { ActionBase, actionSpec, type ActionRunMeta } from '../../../runtime/action-base.ts';
import { action } from '../../../runtime/action-decorator.ts';
import type { CtxOf } from '../../../runtime/spec.ts';
import type { EntriesDeps } from './deps.ts';
import * as tasks from '../source-commands.ts';

const spec = actionSpec({
  id: 'entry.task-list',
  cli: ['task', 'list'],
  http: ['GET', '/api/tasks'],
  summary: '命令任务队列：跨条目列还需要完成的命令（默认待领取），--prompt 给可直接粘贴给 AI 的提示词（带条目定位）',
  flags: {
        status: { type: 'string', default: 'pending', hint: 'pending / draft / done / failed / deleted / all，可逗号组合' },
        entry: { type: 'string', hint: '只看某一条目（id 或标题）' },
        limit: { type: 'number', default: 100, hint: '最多列多少条（1–500，默认 100）' },
        prompt: { type: 'boolean', hint: '输出封装好的提示词（含条目 / 字段 / 资料定位与回写命令）' },
      },
  render: (d: unknown) => tasks.renderCommandTasks(d as Parameters<typeof tasks.renderCommandTasks>[0])
});

export class EntryTaskListAction extends ActionBase<EntriesDeps> {
  @action(spec)
  override run(ctx: CtxOf<typeof spec>, _meta?: ActionRunMeta) {
    return this.deps.get('sourceCommands').listCommandTasks(ctx);
  }
}
