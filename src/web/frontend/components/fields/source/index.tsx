// 原始资料袋（`type: 'source'`）的面板控件入口：注册表只认这一个出口。
//
// 任务 #192 按职责拆成：
//   · 本文件                 —— 第一层（主页面卡片：任务输入窗口 + 就地清单 + 资料袋入口）与注册表出口
//   · SourceDrawer.tsx       —— 第二层（Peek 侧边栏：任务输入 / 清单 / 任务面板 / 附件视图）
//   · TaskComposer.tsx       —— 主页面与 Peek 共用的任务输入窗口（胶囊附件 + 悬浮预览）
//   · CommandPanel.tsx       —— 选中一条任务时的面板（md 渲染 / 实时编辑、执行、标记）
//
// Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
// source 字段的**第一层**（主页面卡片）：一台任务输入窗口（TaskComposer）+ 就地清单 + 资料袋入口。
//
// 任务 #192：
//   · 输入窗口与 Peek 左栏共用同一个 TaskComposer（胶囊附件 + 悬浮预览 + 自适应高度有上限）；
//   · 入袋的任务可携带附件（附件也记 ack），任务完成时附件一起完成；
//   · 在 DSH 面板里，卡片工具栏直接有「交给 DSH」：输入框里的任务（+附件）入袋后立刻把业务场景
//     与这条任务交给 DSH；输入框为空且袋里有待领取任务时，把待领取任务（或整个场景）交给它。
//   · 文档模式仍只留「箭头 + 资料条」一行（读文档时不在正文中间摆输入框）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ControlProps } from '../types.ts';
import { useStore } from '../../../store.tsx';
import { useFieldPeek } from '../../peek/route.ts';
import { listAttachments } from '../../../api/files.ts';
import TaskComposer from './TaskComposer.tsx';
import SourceInlineList from './InlineList.tsx';
import SourceDrawer from './SourceDrawer.tsx';
import { commandStatus, isTaskItem } from '../../../../../shared/fields/source/command.ts';
import { appendSourceTask } from './sendTask.ts';
import type { UploadedFile } from './upload.ts';
import { buildMentionFields, expandWithMentionFields } from './mentionFields.ts';
import { buildFieldScenarioPrompt, isDshEmbedded, sendPromptToDsh } from '../../../util/dshBridge.ts';

export interface SourceFieldControlProps {
  def: any;
  value: any;
  onChange: (value: any) => void;
  /** 条目上下文（entryId / entryTitle / onCommitField）：Peek 深链需要原始 ctx，不能用合并后的 def 代替。 */
  ctx?: Record<string, unknown>;
  onCommit?: (items: any[]) => Promise<boolean | undefined> | undefined;
}

export function SourceControl({ def, value, onChange, ctx }: ControlProps) {
  // 任务 #114：任务 / 附件状态写回要立刻落盘（与 quick/grill 同一个 onCommitField 入口）。
  const commitField = typeof ctx?.onCommitField === 'function'
    ? ctx.onCommitField as (key: string, value: unknown) => Promise<boolean | undefined>
    : undefined;
  return (
    <SourceFieldControl
      def={{ ...def, ...(ctx || {}) }}
      ctx={ctx}
      value={value}
      onChange={onChange}
      onCommit={commitField ? (items: any[]) => commitField(String(def.key), items) : undefined}
    />
  );
}

function SourceFieldControl({ def, value, onChange, ctx, onCommit }: SourceFieldControlProps) {
  const { toast, boot } = useStore() as any;
  const items = Array.isArray(value) ? value : [];
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [expanded, setExpanded] = useState(false);
  const [openSelId, setOpenSelId] = useState<string | null>(null);
  const [selectReq, setSelectReq] = useState<{ id: string; n: number } | null>(null);
  const reqN = useRef(0);
  const stripRef = useRef<any>(null);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => stripRef.current?.focus());
  }, [setOpen]);

  const openBag = (id?: string) => {
    if (id) {
      reqN.current += 1;
      setSelectReq({ id, n: reqN.current });
    } else {
      setSelectReq(null);
    }
    setOpenSelId(id ?? null);
    setOpen(true);
  };

  const pending = items.filter((x) => isTaskItem(x) && commandStatus(x) === 'pending').length;

  // 任务 #200：@ 提及的候选 = 当前条目里的其他 file 字段（字段定义 / 值 / 结构从版面上下文来，
  // 附件名从附件库缓存来；打开 @ 菜单时强制刷新一次，刚挂上的文件也能被提及）。
  const [attachments, setAttachments] = useState<Array<{ id?: string; name?: string }>>([]);
  const entryFields = (ctx as any)?.entryFields;
  const entryValues = (ctx as any)?.entryValues;
  const entryStructure = (ctx as any)?.entryStructure;
  const entryId = String((ctx as any)?.entryId || '');
  const loadAttachmentNames = useCallback((force = false) => {
    listAttachments(force)
      .then((d) => setAttachments(Array.isArray(d?.files) ? d.files : []))
      .catch(() => { /* 附件库读不到：提及仍可用，短介绍退回附件 id */ });
  }, []);
  useEffect(() => { loadAttachmentNames(false); }, [loadAttachmentNames]);
  const mentionFields = useMemo(() => buildMentionFields({
    entryId, fields: entryFields, values: entryValues, structure: entryStructure, attachments,
  }), [entryId, entryFields, entryValues, entryStructure, attachments]);
  const refreshMentionFields = useCallback(() => loadAttachmentNames(true), [loadAttachmentNames]);

  /** 主页面卡片入袋一条任务（可携带附件）：附件先成为附件条目（记 ack），任务携带它们。 */
  const sendTask = async (text: string, uploads: UploadedFile[]): Promise<string | null> => {
    const built = appendSourceTask(items, text, uploads);
    if (!built) { toast('要给一条任务（例如 entry add-field 本条目 --name 项目名称 --type text）', 'bad'); return null; }
    onChange(built.next);
    const ok = onCommit ? await onCommit(built.next) : true;
    return ok === false ? null : built.ack;
  };

  /** 主页卡片直接交给 DSH：有输入 → 先入袋成任务再发；没输入 → 把待领取任务 / 业务场景发过去。 */
  const sendToDsh = async (text: string, uploads: UploadedFile[]): Promise<string | null> => {
    if (!isDshEmbedded() || !def.entryId) return null;
    const fieldCtx = {
      entryId: String(def.entryId),
      entryTitle: def.entryTitle,
      key: String(def.key),
      label: def.label,
      type: def.type,
      sensitive: def.sensitive === true || def.type === 'secret',
    };
    const hasInput = text.trim().length > 0 || uploads.length > 0;
    let bagItems = items;
    let task: any = null;
    if (hasInput) {
      const built = appendSourceTask(items, text, uploads);
      if (!built) { toast('要给一条任务再交给 DSH', 'bad'); return null; }
      onChange(built.next);
      const ok = onCommit ? await onCommit(built.next) : true;
      if (ok === false) { toast('任务入袋失败，未交给 DSH', 'bad'); return null; }
      bagItems = built.next;
      task = built.task;
    } else {
      const tasks = items.filter(isTaskItem);
      task = tasks.find((t) => commandStatus(t) === 'pending') || tasks[0] || null;
    }
    const opts = { value: bagItems, includeJson: boot?.settings?.fieldCopyIncludeJson === true };
    const taskText = task ? expandWithMentionFields(String(task.text || task.name || ''), mentionFields) : '';
    const prompt = buildFieldScenarioPrompt(
      fieldCtx,
      opts,
      task ? { id: String(task.id || ''), text: taskText } : undefined,
    );
    const res = await sendPromptToDsh(prompt, { entryId: String(def.entryId) });
    if (!res.ok) {
      toast(`交给 DSH 失败：${res.error || '未知错误'}`, 'bad');
      return null;
    }
    return task ? `已交给 DSH · 任务 ${task.id}${res.reused ? '（复用会话）' : ''}` : '已交给 DSH';
  };

  return (
    <div className={`source-field${expanded ? ' expanded' : ''}${items.length ? '' : ' empty'}`}>
      {def.doc === true ? (
        <div className="source-strip-row">
          <button
            type="button"
            className="source-caret-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? '收起原始资料清单' : '展开原始资料清单'}
            title={expanded ? '收起清单' : '展开看看袋里有什么'}
          >
            <span className="source-caret" aria-hidden>{expanded ? '▾' : '▸'}</span>
          </button>
          <button
            type="button"
            ref={stripRef}
            className="source-strip"
            onClick={() => openBag()}
            aria-expanded={open}
            aria-label={`打开原始资料袋（${items.length} 条）`}
            title="打开原始资料袋"
          >
            <span className="source-strip-label">{def.label || '原始资料'}</span>
            {items.length ? <span className="tag">{items.length}</span> : null}
            <span className="grow" />
          </button>
        </div>
      ) : (
        <TaskComposer
          variant="card"
          label={def.label || '原始资料'}
          total={items.length}
          pending={pending}
          onSend={sendTask}
          onSendToDsh={isDshEmbedded() && def.entryId ? sendToDsh : undefined}
          dshEmptyOk={pending > 0 || items.some(isTaskItem)}
          onOpenBag={() => openBag()}
          onToggleList={() => setExpanded((v) => !v)}
          expanded={expanded}
          bagRef={stripRef}
          mentionFields={mentionFields}
          onMentionOpen={refreshMentionFields}
        />
      )}

      {expanded && items.length ? (
        <div className="source-inline-wrap">
          <SourceInlineList items={items} onOpen={openBag} />
        </div>
      ) : null}

      {open ? (
        <SourceDrawer
          items={items}
          onChange={onChange}
          onCommit={onCommit}
          onClose={close}
          title={def.entryTitle}
          entryId={def.entryId}
          fieldDef={{ key: def.key, label: def.label, type: def.type, sensitive: def.sensitive === true }}
          initialSelId={openSelId}
          selectReq={selectReq}
          mentionFields={mentionFields}
          onMentionOpen={refreshMentionFields}
        />
      ) : null}
    </div>
  );
}
