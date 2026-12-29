// 任务条目的**执行面板**（任务 #114 / #117 / #178 / #192）：在原始资料袋里选中一条任务时显示。
//
// 口径（协调者确认 + 任务 #192）：
//   · 「领取并执行」走 POST /api/cli（actionId + ctx）**真跑**，但只认白名单
//     （shared/fields/source/command.ts）；白名单外 / 参数不全 / 有歧义 → **不执行**，
//     把原因写进 result、状态标「执行失败」，不猜参数、不静默跳过。
//   · 状态回写不改原文；但人显式点「编辑任务」保存时允许改任务原文（任务 #178）：
//     保存即落盘；已执行 / 失败 / 软删的任务会回到待领取并清掉旧结果。
//   · 任务 #192：任务正文按 markdown 渲染 / 编辑（实时预览：CodeMirror live preview，
//     与 md 字段同一台编辑器）；任务携带的附件以胶囊列出（悬浮看预览）；任务标 done 时
//     由父组件经 shared 的 applyTaskPatch 联动附件一起完成。
//   · 状态机：草稿 → 待领取 → 已执行 / 执行失败 → 已删除（软删，可找回）。
//     只给**合法转移**的按钮（shared 的 canTransition 是唯一判据）；按钮带文字标签。
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { useStore } from '../../../store.tsx';
import {
  COMMAND_STATUS_LABEL, FILE_STATUS_LABEL, canTransition, commandResult, commandStatus,
  commandText, fileStatus, isCommandText, normalizeCommandInput, parseCommand, taskFiles,
} from '../../../../../shared/fields/source/command.ts';
import type { SourceCommandStatus } from '../../../../../shared/fields/source/command.ts';
import type { SourceItem } from '../../../../../shared/fields/types.ts';
import { InfoDot, copyText } from '../../ui/index.tsx';
import { MdView } from '../../mdView/index.tsx';
import { MdLiveEditor } from '../../mdLive/index.tsx';
import type { MdLiveApi } from '../../mdLive/index.tsx';
import { isDshEmbedded } from '../../../util/dshBridge.ts';
import { fmtBytes } from './upload.ts';
import { ChipPreview, useChipPreview } from './FilePreview.tsx';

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

/** 合法的人工标记按钮（当前状态除外；顺序 = 常见操作优先级）。带文字标签，避免图标歧义。 */
const MARK_BUTTONS: Array<{
  to: SourceCommandStatus;
  icon: 'check' | 'x' | 'reload' | 'pencil' | 'trash';
  label: string;
  text: string;
}> = [
  { to: 'done', icon: 'check', label: '标记已执行', text: '已执行' },
  { to: 'failed', icon: 'x', label: '标记执行失败', text: '执行失败' },
  { to: 'pending', icon: 'reload', label: '改回待领取', text: '待领取' },
  { to: 'draft', icon: 'pencil', label: '退回草稿', text: '草稿' },
  { to: 'deleted', icon: 'trash', label: '删除（软删，可找回）', text: '删除' },
];

export default function CommandPanel({
  item,
  items,
  fileRecords,
  byId,
  onPatch,
  onEdit,
  onSendToDsh,
  onOpenFile,
  expandText,
}: {
  item: SourceItem;
  /** 整袋条目：用来把它携带的附件条目（files）找出来展示。 */
  items?: SourceItem[];
  /** 附件库记录（按附件 id），用来显示附件名 / 大小 / 缩略图。 */
  fileRecords?: Record<string, any>;
  /** MdView / MdLiveEditor 的图片表（附件 id → 附件记录）。 */
  byId?: Map<string, any>;
  /** 把状态/结果写回这条 item（父组件负责落盘与联动附件；原文不动）。 */
  onPatch: (patch: {
    status: SourceCommandStatus;
    result?: string;
    executedAt?: string;
    deletedAt?: string;
  }) => Promise<void> | void;
  /** 显式修改任务原文（父组件负责落盘；返回 false = 没改/非法，编辑态保留）。 */
  onEdit: (text: string) => Promise<boolean | void> | boolean | void;
  /** 在 DSH 面板里：把这条任务连同字段业务场景发给 DSH（新建会话并立即发出；返回是否已交付）。 */
  onSendToDsh?: () => Promise<boolean> | boolean;
  /** 点附件胶囊：在资料袋里选中那条附件。 */
  onOpenFile?: (itemId: string) => void;
  /** 任务 #200：把正文里的 @ 字段提及转成带短介绍的纯文本（展示与「领取并执行」都用）。 */
  expandText?: (text: string) => string;
}) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const preview = useChipPreview();
  const clearPreview = preview.clear;
  const editorRef = useRef<MdLiveApi | null>(null);
  const status = commandStatus(item);
  const result = commandResult(item);
  const rawCommandText = commandText(item);
  const plainCommandText = expandText ? expandText(rawCommandText) : rawCommandText;
  const now = () => new Date().toISOString();

  // 切到另一条任务时退出编辑态（草稿不带过去）。
  useEffect(() => {
    setEditing(false);
    setDraft('');
    clearPreview();
  }, [item.id, clearPreview]);

  const copyMd = async (value: string) => {
    const ok = await copyText(value);
    toast(ok ? `已复制 ${value}` : '复制失败：浏览器拒绝了剪贴板访问', ok ? 'ok' : 'bad');
  };

  const startEdit = () => {
    setDraft(rawCommandText);
    setEditing(true);
    requestAnimationFrame(() => editorRef.current?.focus());
  };

  const saveEdit = async () => {
    if (saving) return;
    const next = normalizeCommandInput(draft);
    if (!next || next === 'nx-sk') {
      toast('任务内容不能为空（例如 entry add-field 本条目 --name 项目名称 --type text）', 'bad');
      return;
    }
    setSaving(true);
    try {
      const ok = await onEdit(next);
      if (ok !== false) {
        setEditing(false);
        setDraft('');
      }
    } finally {
      setSaving(false);
    }
  };

  const exec = async () => {
    if (busy) return;
    // 执行用原文 token 解析：@ 提及 token 不含空白，不会被 argv 拆开；展开后的纯文本带空格与括号，
    // 只用于展示 / 复制 / 交给 DSH（AI 读的形态），拿来切参数会把后面的 flag 挤歪。
    const parsed = parseCommand(rawCommandText);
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

  /** 交给 DSH：宿主新建 / 复用会话并立即发出（状态回写由 DSH 里的 agent 做；这里只负责交付）。 */
  const sendToDsh = async () => {
    if (sending || !onSendToDsh) return;
    setSending(true);
    try {
      const ok = await onSendToDsh();
      if (ok) toast('已交给 DSH 处理：做完回来自动刷新状态', 'ok');
    } finally {
      setSending(false);
    }
  };

  const canExec = status === 'pending' || status === 'failed';
  const marks = MARK_BUTTONS.filter((b) => b.to !== status && canTransition(status, b.to));
  const isCli = isCommandText(item.text);
  // 任务携带的附件条目（source 里 kind:'file'）+ 附件库记录。
  const linkedIds = taskFiles(item);
  const linkedFiles = linkedIds
    .map((id) => (items || []).find((x) => String(x.id) === id))
    .filter((x): x is SourceItem => !!x && x.kind === 'file');
  const peekRec = (() => {
    const key = preview.active?.key;
    if (!key) return null;
    const it = linkedFiles.find((f) => String(f.id) === key);
    if (!it) return null;
    return (it.fileId ? fileRecords?.[String(it.fileId)] : null) || null;
  })();

  return (
    <div className="cmd-panel">
      <div className="cmd-panel-head">
        <span className={`tag cmd-status ${status}`}>{COMMAND_STATUS_LABEL[status]}</span>
        <InfoDot
          label="任务说明"
          text={(
            <>
              状态回写不改原文；改任务原文用「编辑任务」（已执行 / 失败 / 软删会回到待领取，携带附件也退回待处理）。
              外部 AI 也可以直接 <code>nx-sk task list</code> 领取、用 <code>task mark</code> 回写状态。
            </>
          )}
        />
        <span className="grow" />
        {!editing ? (
          <button
            type="button"
            className="btn small ghost cmd-panel-edit-btn"
            onClick={startEdit}
            title="修改这条任务（markdown 实时预览；保存即落盘）"
          >
            <Icon name="pencil" size="sm" /> 编辑任务
          </button>
        ) : null}
        {onSendToDsh && isDshEmbedded() ? (
          <button
            type="button"
            className="btn cmd-panel-dsh"
            onClick={() => void sendToDsh()}
            disabled={sending || editing}
            data-dsh-send="task"
            title="把这条任务连同字段业务场景交给 DSH：新建 / 复用 DSH 会话并立即执行（状态由 DSH 里的 agent 回写）"
          >
            {sending ? '发送中…' : '交给 DSH 处理'}
          </button>
        ) : null}
        {isCli ? (
          <button
            type="button"
            className="btn cmd-panel-run"
            onClick={() => void exec()}
            disabled={busy || !canExec || editing}
            title={canExec ? '按白名单执行这条命令（结果写回这一条，原文不改）' : '只有待领取 / 执行失败的命令才能领取执行'}
          >
            {busy ? '执行中…' : '领取并执行'}
          </button>
        ) : null}
      </div>

      {editing ? (
        <div className="cmd-panel-edit-wrap">
          <div className="cmd-panel-edit-md">
            <MdLiveEditor
              ref={editorRef}
              value={draft}
              onChange={setDraft}
              byId={byId}
              onOpenImage={undefined}
              onCopy={copyMd}
              placeholder="任务正文（markdown 实时预览）…"
              ariaLabel="任务正文（markdown 实时编辑）"
              onKeyDown={(e: KeyboardEvent) => {
                // 任务正文允许换行（markdown）：回车不保存，Ctrl+Enter 保存、Esc 取消。
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { void saveEdit(); return true; }
                if (e.key === 'Escape') { setEditing(false); setDraft(''); return true; }
                return false;
              }}
            />
          </div>
          <div className="cmd-panel-edit-actions">
            <button type="button" className="btn small" onClick={() => void saveEdit()} disabled={saving || !draft.trim()}>
              {saving ? '保存中…' : '保存修改'}
            </button>
            <button type="button" className="btn small ghost" onClick={() => { setEditing(false); setDraft(''); }} disabled={saving}>
              取消
            </button>
            <span className="cmd-panel-edit-hint">markdown 实时预览 · Ctrl+Enter 保存 · Esc 取消</span>
          </div>
        </div>
      ) : (
        <div className="md-preview reading cmd-panel-md" aria-label="任务正文">
          <MdView
            text={plainCommandText}
            byId={byId}
            onOpenImage={undefined}
            onToggleTask={undefined}
            onCopy={copyMd}
          />
        </div>
      )}

      {linkedFiles.length ? (
        <div className="cmd-panel-files">
          <span className="cmd-panel-files-label">携带附件</span>
          {linkedFiles.map((f) => {
            const rec = f.fileId ? fileRecords?.[String(f.fileId)] : null;
            const on = preview.active?.key === String(f.id);
            return (
              <span
                key={String(f.id)}
                className={`src-chip-wrap${on ? ' open' : ''}`}
                tabIndex={0}
                onMouseEnter={(e) => preview.show(String(f.id), e.currentTarget)}
                onMouseLeave={() => preview.hide(String(f.id))}
                onFocus={(e) => preview.show(String(f.id), e.currentTarget)}
                onBlur={() => preview.hide(String(f.id))}
                onKeyDown={(e) => { if (e.key === 'Escape') preview.hide(String(f.id)); }}
              >
                <button
                  type="button"
                  className="src-chip as-btn"
                  onClick={() => onOpenFile?.(String(f.id))}
                  title={`${f.name || rec?.name || '附件'}（点击看这一条）`}
                >
                  <span className="src-chip-ico" aria-hidden><Icon name={rec?.isImage ? 'image' : 'book'} size="sm" /></span>
                  <span className="src-chip-name">{f.name || rec?.name || '附件'}</span>
                  <span className={`tag cmd-status ${fileStatus(f)}`}>{FILE_STATUS_LABEL[fileStatus(f)]}</span>
                </button>
              </span>
            );
          })}
          {peekRec ? (
            <ChipPreview
              anchor={preview.active}
              name={peekRec.name || '附件'}
              sub={`本地 · ${fmtBytes(peekRec.bytes) || (peekRec.ext || '文件')}`}
              imageUrl={peekRec.url && peekRec.isImage ? peekRec.url : undefined}
              isImage={!!peekRec.isImage}
            />
          ) : null}
        </div>
      ) : null}

      {marks.length ? (
        <div className="cmd-panel-marks" role="group" aria-label="人工标记状态">
          <span className="cmd-panel-marks-label">标记为</span>
          {marks.map((b) => (
            <button
              key={b.to}
              type="button"
              className="btn ghost cmd-mark-btn"
              onClick={() => void mark(b.to)}
              title={b.label}
              aria-label={b.label}
            >
              <Icon name={b.icon} size="lg" />
              <span>{b.text}</span>
            </button>
          ))}
        </div>
      ) : null}

      {result ? <div className="cmd-panel-result">结果：{result}</div> : null}
      {!isCli ? (
        <div className="cmd-panel-result cmd-panel-noncli">
          这条任务不是 nx-sk 命令原文：点「交给 DSH 处理」让 AI 按业务场景执行，或手工标记状态。
        </div>
      ) : null}
    </div>
  );
}
