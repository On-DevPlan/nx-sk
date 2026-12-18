// 命令条目的**执行面板**（任务 #114）：在原始资料袋里选中一条命令时显示。
//
// 口径（协调者确认）：
//   · 「领取并执行」走 POST /api/cli（actionId + ctx）**真跑**，但只认白名单
//     （shared/fields/source/command.ts）；白名单外 / 参数不全 / 有歧义 → **不执行**，
//     把原因写进 result、状态标「执行失败」，不猜参数、不静默跳过。
//   · 原文一个字都不改；执行结果单独记（status / result / executedAt）。
//   · 保留**人工标记**兜底：外部 AI 拿 CLI 跑完，也能回来把状态勾掉。
import { useState } from 'react';
import { api } from '../../../api/client.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { useStore } from '../../../store.tsx';
import {
  COMMAND_STATUS_LABEL, commandResult, commandStatus, commandText, parseCommand,
} from '../../../../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../../../../shared/fields/source/command.ts';
import type { SourceItem } from '../../../../../shared/fields/types.ts';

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

export default function CommandPanel({
  item,
  onPatch,
}: {
  item: SourceItem;
  /** 把状态/结果写回这条 item（父组件负责落盘；原文不动）。 */
  onPatch: (patch: { status: SourceCommandStatus; result?: string; executedAt?: string }) => Promise<void> | void;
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

  /** 人工标记（外部 AI 跑完回来勾）：不动原文，只改状态；done/failed 记时间。 */
  const mark = async (next: SourceCommandStatus) => {
    await onPatch({
      status: next,
      ...(next === 'pending' ? { executedAt: '' } : { executedAt: now() }),
    });
    toast(`已标记为「${COMMAND_STATUS_LABEL[next]}」`);
  };

  return (
    <div className="cmd-panel">
      <div className="cmd-panel-head">
        <span className={`tag cmd-status ${status}`}>{COMMAND_STATUS_LABEL[status]}</span>
        <span className="grow" />
        <button
          type="button"
          className="btn small"
          onClick={() => void exec()}
          disabled={busy}
          title="按白名单执行这条命令（结果写回这一条，原文不改）"
        >
          {busy ? '执行中…' : '领取并执行'}
        </button>
        <button
          type="button"
          className="btn small ghost icon-btn"
          onClick={() => void mark('done')}
          title="标记已执行（外部 CLI 跑完后回来勾）"
          aria-label="标记已执行"
        >
          <Icon name="check" size="sm" />
        </button>
        <button
          type="button"
          className="btn small ghost icon-btn"
          onClick={() => void mark('failed')}
          title="标记执行失败"
          aria-label="标记执行失败"
        >
          <Icon name="x" size="sm" />
        </button>
        <button
          type="button"
          className="btn small ghost icon-btn"
          onClick={() => void mark('pending')}
          title="重置为待领取"
          aria-label="重置为待领取"
        >
          <Icon name="reload" size="sm" />
        </button>
      </div>
      <pre className="cmd-panel-text">{commandText(item)}</pre>
      {result ? <div className="cmd-panel-result">结果：{result}</div> : null}
      <div className="cmd-panel-note">
        原文不改；执行结果单独记。外部 AI 也可以直接 `nx-sk entry get` 读命令、用
        `entry source-mark` 回写状态。
      </div>
    </div>
  );
}
