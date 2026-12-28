// source 命令任务的**历史管理**（任务 #117）：Peek 里「历史」按钮打开的第三层视图。
//
// 数据只从 `GET /api/entries/:ref/task-history` 读（服务端按字段历史版本还原，
// 与 `nx-sk task history <条目>` 同一份）——不在前端自己 diff 历史版本，
// 否则「命令行看到的历史」和「面板看到的历史」迟早对不上。
//
// 这一层回答两个问题：
//   1. **完成进度**：多少条已执行 / 待领取 / 失败 / 草稿 / 已删除（软删仍在历史里）；
//   2. **每条任务的来龙去脉**：入袋（ack）→ 状态变化 → 结果，按时间排。
import { useEffect, useState } from 'react';
import { api } from '../../../api/client.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { COMMAND_STATUS_LABEL } from '../../../../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../../../../shared/fields/source/command.ts';

/** 资料袋底部条上的「任务历史」开关（任务 #191：从 Peek 头部收进袋内，与历史视图住同一处）。 */
export function SourceHistoryButton({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <div className="source-list-foot">
      <button
        type="button"
        className={`btn small ghost source-history-btn${active ? ' on' : ''}`}
        onClick={onToggle}
        title={active ? '返回资料清单' : '看命令任务历史与完成进度'}
        aria-label={active ? '返回资料清单' : '命令任务历史'}
        aria-pressed={active}
      >
        <Icon name="history" size="sm" />
        <span>{active ? '返回清单' : '任务历史'}</span>
      </button>
    </div>
  );
}

interface TaskEvent {
  kind: 'submit' | 'status' | 'result' | 'edit' | 'removed';
  at: string;
  rev: number;
  from: string;
  to: string;
  label: string;
  note: string;
}

interface TaskRow {
  id: string;
  command: string;
  status: SourceCommandStatus;
  statusLabel: string;
  result: string;
  ackAt: string;
  addedAt: string;
  executedAt: string;
  deletedAt: string;
  removed: boolean;
  events: TaskEvent[];
}

interface TaskHistoryData {
  entry: { id: string; title: string };
  field: { key: string; label: string };
  count: number;
  progress: {
    total: number;
    draft: number;
    pending: number;
    done: number;
    failed: number;
    deleted: number;
    removed: number;
    donePercent: number;
  };
  tasks: TaskRow[];
}

function fmtAt(at: string): string {
  if (!at) return '—';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function TaskHistory({ entryId, onBack }: { entryId: string; onBack: () => void }) {
  const [data, setData] = useState<TaskHistoryData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    api<TaskHistoryData>(`/api/entries/${encodeURIComponent(entryId)}/task-history`)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [entryId]);

  const p = data?.progress;
  const denominator = p ? p.pending + p.done + p.failed : 0;
  return (
    <div className="task-history">
      <div className="task-history-head">
        <button type="button" className="btn small ghost" onClick={onBack}>返回清单</button>
        <strong>命令任务</strong>
        {p ? (
          <span className="task-history-progress">
            <span className="task-history-bar" aria-hidden><i style={{ width: `${p.donePercent}%` }} /></span>
            <span className="nowrap">完成 {p.done}/{denominator} · {p.donePercent}%</span>
          </span>
        ) : null}
        <span className="grow" />
        {data ? <span className="tag">{data.count} 条</span> : null}
      </div>

      {p ? (
        <div className="task-history-counts">
          {p.draft ? <span className="tag cmd-status draft">草稿 {p.draft}</span> : null}
          <span className="tag cmd-status pending">待领取 {p.pending}</span>
          <span className="tag cmd-status done">已执行 {p.done}</span>
          {p.failed ? <span className="tag cmd-status failed">失败 {p.failed}</span> : null}
          {p.deleted ? <span className="tag cmd-status deleted">已删除 {p.deleted}</span> : null}
          {p.removed ? <span className="tag cmd-status deleted">已移除 {p.removed}</span> : null}
        </div>
      ) : null}

      {error ? <div className="block bad">{error}</div> : null}
      {!data && !error ? <div className="hint pad">加载中…</div> : null}
      {data && !data.count ? <div className="hint pad">还没有命令任务：在清单上方的输入框里敲一条命令，回车入袋。</div> : null}

      {data?.tasks.length ? (
        <div className="task-history-list">
          {data.tasks.map((t) => (
            <div className="task-history-item" key={t.id}>
              <div className="task-history-row">
                <span className={`tag cmd-status ${t.removed ? 'deleted' : t.status}`}>
                  {t.removed ? '已移除' : COMMAND_STATUS_LABEL[t.status]}
                </span>
                <span className="task-history-cmd mono">{t.command}</span>
                <span className="task-history-id mono">{t.id}</span>
              </div>
              <div className="task-history-meta">
                {t.ackAt ? <span>入袋 {fmtAt(t.ackAt)}</span> : null}
                {t.executedAt ? <span>执行 {fmtAt(t.executedAt)}</span> : null}
                {t.deletedAt ? <span>删除 {fmtAt(t.deletedAt)}</span> : null}
                {t.result ? <span className="task-history-result">→ {t.result.split('\n')[0]}</span> : null}
              </div>
              {t.events.length > 1 ? (
                <ol className="task-history-events">
                  {t.events.map((e, i) => (
                    <li key={`${e.rev}-${i}-${e.kind}`}>
                      <span className="task-history-at">{e.at ? fmtAt(e.at) : '—'}</span>
                      {e.label}
                      {e.note ? ` · ${e.note.split('\n')[0]}` : ''}
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
