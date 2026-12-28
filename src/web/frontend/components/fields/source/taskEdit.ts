// 面板里显式修改一条任务原文的纯函数（与 CLI `task update` 同语义）。
//
// 状态回写不改原文；但人点「编辑任务」保存时允许改：改完已执行 / 失败 / 软删的任务
// 回到待领取并清掉旧结果（避免旧产出挂在新命令上）；pending / draft 保持原状态。
// 任务 #192：改完的任务回到待领取时，它携带的附件也随 applyTaskPatch 退回「已收下」。
import { applyTaskPatch, commandStatus, normalizeCommandInput, taskTitleOf } from '../../../../../shared/fields/source/command.ts';

export interface TaskEditResult {
  ok: boolean;
  unchanged?: boolean;
  next?: any[];
  resetFrom?: string;
  message?: string;
}

export function applyTaskEdit(items: any[], id: string, rawText: string): TaskEditResult {
  const command = normalizeCommandInput(String(rawText || ''));
  if (!command || command === 'nx-sk') {
    return { ok: false, message: '任务内容不能为空（例如 entry add-field 本条目 --name 项目名称 --type text）' };
  }
  const target = items.find((x) => String(x.id) === id);
  if (!target) return { ok: false, message: '这条任务已不在资料袋里' };
  if (target.kind !== 'task') return { ok: false, message: '这条是附件，不是任务' };
  if (command === normalizeCommandInput(String(target.text || ''))) {
    return { ok: true, unchanged: true, next: items, message: '任务原文没有变化' };
  }
  const from = commandStatus(target);
  const reset = from === 'done' || from === 'failed' || from === 'deleted';
  const firstLine = taskTitleOf(command);
  const edited = { ...target, text: command, name: firstLine };
  let next = items.map((x) => (String(x.id) === id ? edited : x));
  if (reset) {
    // 走 shared 的唯一写口径：任务回到待领取，它携带的已完附件也退回待处理。
    next = applyTaskPatch(next, id, { status: 'pending', result: '', executedAt: '', deletedAt: '' });
  }
  const label = from === 'done' ? '已执行' : from === 'failed' ? '执行失败' : '已删除';
  return {
    ok: true,
    next,
    resetFrom: reset ? label : '',
    message: reset ? `已保存修改（原「${label}」→ 待领取）` : '已保存修改',
  };
}
