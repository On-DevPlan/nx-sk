// 命令条目的**执行面板**（任务 #114 / #117）：在原始资料袋里选中一条命令时显示。
//
// 口径（协调者确认）：
//   · 「领取并执行」走 POST /api/cli（actionId + ctx）**真跑**，但只认白名单
//     （shared/fields/source/command.ts）；白名单外 / 参数不全 / 有歧义 → **不执行**，
//     把原因写进 result、状态标「执行失败」，不猜参数、不静默跳过。
//   · 原文一个字都不改；执行结果单独记（status / result / executedAt / deletedAt）。
//   · 状态机：草稿 → 待领取 → 已执行 / 执行失败 → 已删除（软删，可找回）。
//     面板只给**合法转移**的按钮（shared 的 canTransition 是唯一判据）。
//   · 保留**人工标记**兜底：外部 AI 拿 CLI 跑完，也能回来把状态勾掉。
import { useState } from 'react';
import { api } from '../../../api/client.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { useStore } from '../../../store.tsx';
import {
  COMMAND_STATUS_LABEL, canTransition, commandResult, commandStatus,
  commandText, parseCommand,
} from '../../../../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../../../../shared/fields/source/command.ts';
import type { SourceItem } from '../../../../../shared/fields/types.ts';
import { InfoDot } from '../../ui/index.tsx';

/** 执行成功后给一句人话（不同 action 的返回形状不同，只取最能确认「真做了」的那句）。 */
function successSummary(actionId: string, data: any): string {
  if (actionId === 'entry.add-field') {
    const label = data?.addedField?.label || data?.addedField?.name || data?.addedField?.key || '字段';
    return `已添加字段「${label}」`;
  }
  if (actionId === 'entry.add') {
    const id = data?.id || data?.entry?.id || '';
    const title = data?.title || data?.entry?.title || '';
    return title ? `已创建条目「${title}」${id ? `（${id}）` : ''}` : '已创建条目';
  }
  if (actionId === 'entry.update') return '已更新条目';
  return '已执行';
}

/** 合法的人工状态按钮（当前状态除外；顺序 = 常见操作优先级）。 */
const MARK_BUTTONS: Array<{ to: SourceCommandStatus; icon: 'check' | 'x' | 'reload' | 'pencil' | 'trash'; label: string }> = [
  { to: 'done', icon: 'check', label: '标记已执行' },
  { to: 'failed', icon: 'x', label: '标记执行失败' },
  { to: 'pending', icon: 'reload', label: '改回待领取' },
  { to: 'draft', icon: 'pencil', label: '退回草稿' },
  { to: 'deleted', icon: 'trash', label: '删除（软删，可找回）' },
];

export default function CommandPanel({
  item,
  onPatch,
}: {
  item: SourceItem;
  /** 把状态/结果写回这条 item（父组件负责落盘；原文不动）。 */
  onPatch: (patch: {
    status: SourceCommandStatus;
    result?: string;
    executedAt?: string;
    deletedAt?: string;
  }) => Promise<void> | void;
}) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const status = commandStatus(item);
  const result = commandResult(item);
  const now = () => new Date().toISOString();

  const exec = async () => {
    if (busy) return;
    const parsed = parseCommand(commandText(item));
    setBusy(true);
    try {
      if (!parsed.ok) {
        const reason = parsed.reason || '命令不在白名单里';
        await onPatch({ status: 'failed', result: reason, executedAt: now() });
        toast(`未执行：${reason}`, 'bad');
        return;
      }
      const data = await api('/api/cli', { method: 'POST', body: { actionId: parsed.actionId, ctx: parsed.ctx } });
      const summary = successSummary(parsed.actionId || '', data);
      await onPatch({ status: 'done', result: summary, executedAt: now() });
      toast(summary);
    } catch (e) {
      const message = (e as Error)?.message || String(e);
      await onPatch({ status: 'failed', result: message, executedAt: now() });
      toast(`执行失败：${message}`, 'bad');
    } finally {
      setBusy(false);
    }
  };

  /** 人工标记（外部 AI 跑完回来勾）：不动原文，只改状态；执行 / 删除记时间。 */
  const mark = async (next: SourceCommandStatus) => {
    const at = now();
    await onPatch({
      status: next,
      ...(next === 'done' || next === 'failed' ? { executedAt: at, deletedAt: '' } : {}),
      ...(next === 'draft' || next === 'pending' ? { executedAt: '', deletedAt: '' } : {}),
      ...(next === 'deleted' ? { deletedAt: at } : {}),
    });
    toast(`已标记为「${COMMAND_STATUS_LABEL[next]}」`);
  };

  const canExec = status === 'pending' || status === 'failed';
  // 任务 #121：状态只在这一处（右侧正文头部）出现；小字说明收进 InfoDot，
  // 主操作「领取并执行」用常规按钮（其余标记按钮退成一排图标）。
  // 任务 #163：标记图标用 lg（16px，与 viewBox 1:1）渲染——sm 档 12px 会把 16 格线稿
  // 缩到 0.75×，描边掉到 1px 以下被抗锯齿糊成浅灰；按钮同步放大到 28px 与主按钮同高。
  return (
    <div className="cmd-panel">
      <div className="cmd-panel-head">
        <span className={`tag cmd-status ${status}`}>{COMMAND_STATUS_LABEL[status]}</span>
        <InfoDot
          label="命令任务说明"
          text={(
            <>
              原文不改；状态与结果单独记。外部 AI 也可以直接 <code>nx-sk task list</code> 领取、
              用 <code>task mark</code> 回写状态。
            </>
          )}
        />
        <span className="grow" />
        <button
          type="button"
          className="btn cmd-panel-run"
          onClick={() => void exec()}
          disabled={busy || !canExec}
          title={canExec ? '按白名单执行这条命令（结果写回这一条，原文不改）' : '只有待领取 / 执行失败的命令才能领取执行'}
        >
          {busy ? '执行中…' : '领取并执行'}
        </button>
        <span className="cmd-panel-marks">
          {MARK_BUTTONS.filter((b) => b.to !== status && canTransition(status, b.to)).map((b) => (
            <button
              key={b.to}
              type="button"
              className="btn ghost icon-btn cmd-mark-btn"
              onClick={() => void mark(b.to)}
              title={b.label}
              aria-label={b.label}
            >
              <Icon name={b.icon} size="lg" />
            </button>
          ))}
        </span>
      </div>
      <pre className="cmd-panel-text">{commandText(item)}</pre>
      {result ? <div className="cmd-panel-result">结果：{result}</div> : null}
    </div>
  );
}
