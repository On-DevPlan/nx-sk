// 命令任务队列的 action 声明（任务 #117）：CLI 与 HTTP 同源，实现全在 source-commands.ts。
//
// 三条命令构成外部 AI 的完整闭环：
//   task add     投递一条命令 → 拿到 ack（定位 + 回写命令）
//   task list    快速查还需要完成的命令（--prompt 给可直接粘贴的提示词）
//   task mark    执行完回写状态（`entry source-mark` 的别名，同一份实现）
//   task history 按字段历史还原每条任务的提交与状态变化 + 完成进度
import type { Action } from '../../runtime/spec.ts';
import * as tasks from './source-commands.ts';

export const taskActions: Action[] = [
  {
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
    run: (ctx: { status?: string; entry?: string; limit?: number; prompt?: boolean } = {}) => tasks.listCommandTasks(ctx),
    render: (d: any) => tasks.renderCommandTasks(d),
  },
  {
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
    run: (ctx: { ref?: string; command?: string; status?: string; name?: string; 'dry-run'?: boolean } = {}) => tasks.addSourceCommand(ctx),
    render: (d: any) => tasks.renderTaskAdd(d),
  },
  {
    id: 'entry.task-history',
    cli: ['task', 'history'],
    http: ['GET', '/api/entries/:ref/task-history'],
    summary: '命令任务历史：按字段历史版本还原每条任务的提交 / 状态变化，并给出完成进度',
    args: [{ name: 'ref', required: false }],
    flags: {
      limit: { type: 'number', hint: '最多读多少版字段历史（默认 200，上限 500）' },
    },
    run: (ctx: { ref?: string; limit?: number } = {}) => tasks.getCommandHistory(ctx),
    render: (d: any) => tasks.renderTaskHistory(d),
  },
];
