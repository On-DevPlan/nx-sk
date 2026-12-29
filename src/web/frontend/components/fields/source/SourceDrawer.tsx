// 原始资料袋（`type: 'source'`）的侧边栏（Peek）本体：左边是清单 + 任务输入窗口，右边是选中那条的正文。
//
// 任务 #192：source 只有两种区块——**任务**（task，md 正文 / 可携带附件 / 有 ack 与状态机）
// 与**附件**（file，入袋记 ack 与状态，任务完成时随任务一起完成）。
// 文字 / 网址不再是 source 的类型（老数据在 core 归一里读成任务草稿）。
//
// 三条可访问性硬要求（来自 WCAG 2.2 AA，不是装饰）：
//   1. **拖拽不能是唯一入口**：必须同时给「选择文件」按钮与「任务输入框」，且全程键盘可达。
//   2. **焦点看得见**：侧边栏里每个可点的东西都有 focus 环。
//   3. **焦点不被遮住 / 关掉要还回来**：打开时聚焦清单，关掉时焦点回到折叠条。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listAttachments } from '../../../api/files.ts';
import { Icon } from '../../../asset/icon/index.tsx';
import { Copyable } from '../../ui/index.tsx';
import { Peek, peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash } from '../../peek/route.ts';
import { useStore } from '../../../store.tsx';
import TaskComposer from './TaskComposer.tsx';
import CommandPanel from './CommandPanel.tsx';
import TaskHistory, { SourceHistoryButton } from './TaskHistory.tsx';
import {
  COMMAND_STATUS_LABEL, FILE_STATUS_LABEL, applyTaskPatch, commandStatus, fileStatus,
  isTaskItem, removeBagItem, taskFiles,
} from '../../../../../shared/fields/source/command.ts';
import { makeFileItem } from '../../../../../shared/fields/source/command.ts';
import { KIND_LABEL, KIND_TAG, fmtTime, kindOf, titleOf } from './meta.ts';
import { applyTaskEdit } from './taskEdit.ts';
import { appendSourceTask, newSourceItemId } from './sendTask.ts';
import { fmtBytes, uploadToLibrary } from './upload.ts';
import type { UploadedFile } from './upload.ts';
import { buildFieldScenarioPrompt, sendPromptToDsh } from '../../../util/dshBridge.ts';
import { expandWithMentionFields } from './mentionFields.ts';
import type { MentionField } from './mentionFields.ts';

// —— 清单 / 预览之间的拖拽线 ——
const SRC_W_KEY = 'nx-sk-source-list-w';
const SRC_W_DEFAULT = 264;
const SRC_W_MIN = 160;
const SRC_W_MAX = 560;
// 预览区至少留这么宽：清单再想宽也不能把正文挤没。
const SRC_VIEW_MIN = 140;

function loadSrcW(): number {
  try {
    const n = Math.round(Number(localStorage.getItem(SRC_W_KEY)));
    if (Number.isFinite(n) && n >= SRC_W_MIN && n <= SRC_W_MAX) return n;
  } catch { /* 隐私模式 */ }
  return SRC_W_DEFAULT;
}

export interface SourceDrawerProps {
  items: any[];
  onChange: (value: any) => void;
  /** 任务 / 附件状态要**立刻落盘**（外部 AI 从库里读），不能等手动保存。 */
  onCommit?: (items: any[]) => Promise<boolean | undefined> | undefined;
  onClose: () => void;
  title?: string;
  entryId?: string;
  /** Peek 头部的「复制字段定位」——字段定义（key / 类型 / 名称）。 */
  fieldDef?: { key: string; label?: string; type?: string; sensitive?: boolean };
  /** 从就地清单点进来时带着的那一条 id（不给 = 默认第一条）。 */
  initialSelId?: string | null;
  /** 「现在选中这一条」的请求（就地清单点了一条就带 nonce 发过来）。 */
  selectReq?: { id: string; n: number } | null;
  /** 任务 #200：当前条目里可被 @ 提及的 file 字段。 */
  mentionFields?: MentionField[];
  onMentionOpen?: () => void;
}

/**
 * 抽屉本体。单独一个组件：它有自己的焦点生命周期（打开聚焦、关闭归还），
 * 混在字段控件里会让两件事互相干扰。
 */
export default function SourceDrawer({
  items, onChange, onCommit, onClose, title, entryId, fieldDef, initialSelId, selectReq,
  mentionFields, onMentionOpen,
}: SourceDrawerProps) {
  const { toast, boot } = useStore() as any;
  const [selId, setSelId] = useState(() => initialSelId || items[0]?.id || null);
  const [dragOver, setDragOver] = useState(false);
  const [files, setFiles] = useState<Record<string, any>>({});
  const [uploading, setUploading] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const focusOnOpen = useRef(true);
  const [focusTick, setFocusTick] = useState(0);
  const setListRef = useCallback((el: HTMLDivElement | null) => {
    listRef.current = el;
    setListEl(el);
  }, []);
  const fileRef = useRef<any>(null);
  const dragDepth = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [listW, setListW] = useState(loadSrcW);
  const listWRef = useRef(listW);
  const [dragSplit, setDragSplit] = useState(false);

  useEffect(() => {
    if (!dragSplit) return undefined;
    const move = (ev: MouseEvent) => {
      const box = bodyRef.current?.getBoundingClientRect();
      if (!box) return;
      const max = Math.max(SRC_W_MIN, Math.min(SRC_W_MAX, Math.round(box.width - SRC_VIEW_MIN)));
      const w = Math.round(Math.max(SRC_W_MIN, Math.min(max, ev.clientX - box.left)));
      listWRef.current = w;
      setListW(w);
    };
    const up = () => {
      setDragSplit(false);
      try { localStorage.setItem(SRC_W_KEY, String(listWRef.current)); } catch { /* 隐私模式 */ }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.classList.add('col-resizing');
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
    };
  }, [dragSplit]);

  const [mode, setMode] = useState<PeekMode>(() => peekDefault('source', 'side'));
  const [showHistory, setShowHistory] = useState(false);

  const loadFiles = useCallback(async (force = false) => {
    try {
      const d = await listAttachments(force);
      const map: Record<string, any> = {};
      for (const f of d?.files || []) map[f.id] = f;
      setFiles(map);
    } catch { /* 附件库读不到：仍可编辑消息 / 任务 */ }
  }, []);
  useEffect(() => { loadFiles(true); }, [loadFiles]);

  // 打开时聚焦清单里**选中的那条**：键盘用户一进来就知道自己在哪。
  useEffect(() => {
    if (!listEl || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    const target = listEl.querySelector<HTMLElement>('.source-item.sel') || listEl.querySelector<HTMLElement>('button');
    target?.focus();
  }, [listEl]);

  useEffect(() => {
    if (!selectReq) return;
    setSelId(selectReq.id);
    setFocusTick((n) => n + 1);
  }, [selectReq]);

  useEffect(() => {
    if (!focusTick) return;
    const root = listRef.current;
    const target = root?.querySelector<HTMLElement>('.source-item.sel') || root?.querySelector<HTMLElement>('button');
    target?.focus();
  }, [focusTick]);

  const expandTaskText = useCallback(
    (value: string) => expandWithMentionFields(value, mentionFields),
    [mentionFields],
  );
  const byId = useMemo(() => new Map(Object.entries(files)), [files]);
  const selected = useMemo(() => items.find((x) => x.id === selId) || items[0] || null, [items, selId]);
  // 任务 #194：软删（已删除）的条目不再混在清单正文里——单独收进可展开的一栏，想看 / 找回再点开。
  const isDeletedItem = (x: any) => (kindOf(x) === 'file' ? fileStatus(x) === 'deleted' : commandStatus(x) === 'deleted');
  const current = useMemo(() => items.filter((x) => !x.superseded && !isDeletedItem(x)), [items]);
  const deleted = useMemo(() => items.filter((x) => !x.superseded && isDeletedItem(x)), [items]);
  const olds = useMemo(() => items.filter((x) => x.superseded), [items]);
  const [showOld, setShowOld] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  /** 面板提交一条任务（可携带附件）：附件先成为附件条目（记 ack），任务带着它们的 id 入袋。 */
  const sendTask = async (text: string, uploads: UploadedFile[]): Promise<string | null> => {
    const built = appendSourceTask(items, text, uploads);
    if (!built) { toast('要给一条任务（例如 entry add-field 本条目 --name 项目名称 --type text）', 'bad'); return null; }
    onChange(built.next);
    setSelId(String(built.task.id));
    if (onCommit) await onCommit(built.next);
    return built.ack;
  };

  /** 直接添加附件（不挂任务）：每张都记入袋回执 ack 与初始状态「已收下」。 */
  const addAttachments = async (fileList: File[] | null | undefined): Promise<string | null> => {
    const picked = [...(fileList || [])].filter(Boolean);
    if (!picked.length) return null;
    setUploading(picked.length);
    const added: any[] = [];
    const recs: UploadedFile[] = [];
    try {
      for (const file of picked) {
        try {
          const rec = await uploadToLibrary(file);
          recs.push(rec);
          added.push(makeFileItem(rec.id, { id: newSourceItemId(), name: String(rec.name || file.name || '附件') }));
        } catch (e: any) {
          toast(`上传失败：${e?.message || e}`, 'bad');
        }
      }
      if (!added.length) return null;
      if (recs.length) {
        setFiles((prev) => {
          const map = { ...prev };
          for (const r of recs) if (r?.id) map[r.id] = r;
          return map;
        });
      }
      const next = [...items, ...added];
      onChange(next);
      setSelId(String(added[added.length - 1].id));
      if (onCommit) await onCommit(next);
      const ack = `已入袋 · 附件已收下 · ${added.map((a) => a.id).join('、')}`;
      toast(ack);
      loadFiles(true);
      return ack;
    } finally {
      setUploading(0);
    }
  };

  /** 显式修改一条任务原文：保存即落盘；已执行/失败/软删回到待领取且携带附件退回待处理。 */
  const editCommandItem = useCallback(async (id: string, rawText: string): Promise<boolean> => {
    const res = applyTaskEdit(items, id, rawText);
    if (!res.ok) { toast(res.message || '修改失败', 'bad'); return false; }
    if (res.unchanged) { toast('任务原文没有变化'); return true; }
    const next = res.next!;
    onChange(next);
    if (onCommit) await onCommit(next);
    toast(res.message || '已保存修改');
    return true;
  }, [items, onChange, onCommit, toast]);

  /** 任务状态 / 结果写回：先过 shared 的 applyTaskPatch（联动携带附件），再**立刻落盘**。 */
  const patchCommandItem = useCallback(async (id: string, patch: Record<string, unknown>) => {
    const next = applyTaskPatch(items, id, patch as any);
    onChange(next);
    if (onCommit) await onCommit(next);
  }, [items, onChange, onCommit]);

  /** 附件状态回写（人工标记已完成 / 改回待处理）：同样立刻落盘。 */
  const patchFileItem = useCallback(async (id: string, patch: Record<string, unknown>) => {
    const next = items.map((x) => (String(x.id) === id ? { ...x, ...patch } : x));
    onChange(next);
    if (onCommit) await onCommit(next);
  }, [items, onChange, onCommit]);

  /** 从袋里移除这一条：**立刻落盘**（不能只改本地草稿——刷新又回来等于删不掉）。 */
  const removeSel = async () => {
    if (!selected) return;
    const name = titleOf(selected);
    const next = removeBagItem(items, String(selected.id));
    onChange(next);
    const still = next.filter((x) => !x.superseded && !isDeletedItem(x));
    setSelId(String(still[0]?.id || next[0]?.id || '') || null);
    if (onCommit) {
      const ok = await onCommit(next);
      if (ok === false) {
        onChange(items);
        setSelId(String(selected.id));
        toast('移除失败，未落盘', 'bad');
        return;
      }
    }
    toast(`已从袋里移除「${name.slice(0, 20)}」`);
  };

  const onDrop = async (e: any) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const list = [...(e.dataTransfer?.files || [])];
    if (list.length) await addAttachments(list);
  };

  const fileRec = selected && kindOf(selected) === 'file' ? files[selected.fileId] : null;
  // 这条附件被哪条任务携带（任务完成 / 退回时它会联动）。
  const ownerTask = selected && kindOf(selected) === 'file'
    ? items.find((t) => isTaskItem(t) && taskFiles(t).includes(String(selected.id)))
    : null;

  const fieldCtx = entryId && fieldDef ? {
    entryId: String(entryId),
    entryTitle: title,
    key: String(fieldDef.key),
    label: fieldDef.label,
    type: fieldDef.type,
    sensitive: fieldDef.sensitive === true || fieldDef.type === 'secret',
  } : null;
  const scenarioOpts = { value: items, includeJson: boot?.settings?.fieldCopyIncludeJson === true };

  return (
    <>
      <Peek
        ariaLabel="原始资料（侧边栏）"
        title="原始资料"
        entryTitle={title || undefined}
        meta={items.length ? <span className="tag">{items.length} 条</span> : undefined}
        fieldCopy={fieldDef && entryId
          ? { def: fieldDef as any, entryId: String(entryId), entryTitle: title, value: items }
          : undefined}
        mode={mode}
        onMode={setMode}
        onClose={onClose}
        className="source-drawer"
        persistKey="source"
        defaultMode="side"
        newTabHref={entryId ? peekHash(entryId, String(fieldDef?.key || '')) : undefined}
      >
        <div className="source-drawer-body" ref={bodyRef}>
          {/* 左：任务输入窗口 + 清单 */}
          <div
            className={`source-list-pane${dragOver ? ' drag' : ''}`}
            style={{ flex: `0 0 ${listW}px` }}
            onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragOver(false); } }}
            onDrop={onDrop}
          >
            <div className="source-paste">
              <div className="source-paste-head">
                <span className="source-paste-label">任务输入</span>
                {uploading ? <span className="hint nowrap">上传中 {uploading}…</span> : null}
                <span className="grow" />
                <button
                  type="button"
                  className="btn small ghost source-attach-only"
                  onClick={() => fileRef.current?.click()}
                  title="不挂在任务上，直接作为附件条目入袋（记回执 ack）；也可把文件拖到这一栏"
                >
                  <Icon name="upload" size="sm" /> 添加附件到袋
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const list = [...(e.target.files || [])];
                    e.target.value = '';
                    if (list.length) void addAttachments(list);
                  }}
                />
              </div>
              <TaskComposer
                variant="pane"
                onSend={sendTask}
                mentionFields={mentionFields}
                onMentionOpen={onMentionOpen}
                placeholder="输入任务（可带附件 / @ file 字段），回车入袋；Shift+Enter 换行"
              />
            </div>

            <div className="source-items" ref={setListRef}>
              {!current.length && !deleted.length && !olds.length ? (
                <div className="hint pad">袋子是空的。输入一条任务（可带附件），或把文件拖到这一栏成为附件。</div>
              ) : null}

              {current.map((it) => {
                const kind = kindOf(it);
                const nFiles = kind === 'task' ? taskFiles(it).length : 0;
                return (
                  <button
                    type="button"
                    key={it.id}
                    className={`source-item${selected?.id === it.id ? ' sel' : ''}`}
                    onClick={() => setSelId(it.id)}
                  >
                    <span className={`tag ${KIND_TAG[kind] || ''}`}>{KIND_LABEL[kind] || kind}</span>
                    <span className="source-item-name">{titleOf(it)}</span>
                    {kind === 'task' ? (
                      <span className={`tag cmd-status ${commandStatus(it)}`}>{COMMAND_STATUS_LABEL[commandStatus(it)]}</span>
                    ) : (
                      <span className={`tag cmd-status ${fileStatus(it)}`}>{FILE_STATUS_LABEL[fileStatus(it)]}</span>
                    )}
                    {nFiles ? <span className="source-item-files">附件 {nFiles}</span> : null}
                    {it.at || it.addedAt ? <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span> : null}
                  </button>
                );
              })}

              {deleted.length ? (
                <>
                  <button type="button" className="source-old-toggle" onClick={() => setShowDeleted((v) => !v)}>
                    {showDeleted ? '▾' : '▸'} 已删除的 {deleted.length} 条（可找回）
                  </button>
                  {showDeleted ? deleted.map((it) => (
                    <button
                      type="button"
                      key={it.id}
                      className={`source-item old${selected?.id === it.id ? ' sel' : ''}`}
                      onClick={() => setSelId(it.id)}
                      title="已删除（软删）；点开可找回"
                    >
                      <span className={`tag ${KIND_TAG[kindOf(it)] || ''}`}>{KIND_LABEL[kindOf(it)] || kindOf(it)}</span>
                      <span className="source-item-name">{titleOf(it)}</span>
                      <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span>
                    </button>
                  )) : null}
                </>
              ) : null}

              {olds.length ? (
                <>
                  <button type="button" className="source-old-toggle" onClick={() => setShowOld((v) => !v)}>
                    {showOld ? '▾' : '▸'} 已被取代的 {olds.length} 条（留痕）
                  </button>
                  {showOld ? olds.map((it) => (
                    <button
                      type="button"
                      key={it.id}
                      className={`source-item old${selected?.id === it.id ? ' sel' : ''}`}
                      onClick={() => setSelId(it.id)}
                      title={`已被更新的取代${it.supersededBy ? `（${it.supersededBy}）` : ''}`}
                    >
                      <span className={`tag ${KIND_TAG[kindOf(it)] || ''}`}>{KIND_LABEL[kindOf(it)] || kindOf(it)}</span>
                      <span className="source-item-name">{titleOf(it)}</span>
                      <span className="source-item-time">{fmtTime(it.at || it.addedAt)}</span>
                    </button>
                  )) : null}
                </>
              ) : null}
            </div>
            {entryId ? <SourceHistoryButton active={showHistory} onToggle={() => setShowHistory((v) => !v)} /> : null}
          </div>

          <div
            className={`source-splitter${dragSplit ? ' active' : ''}`}
            role="separator"
            aria-orientation="vertical"
            title="拖动调整清单 / 预览宽度（双击恢复默认）"
            onMouseDown={() => setDragSplit(true)}
            onDoubleClick={() => {
              listWRef.current = SRC_W_DEFAULT;
              setListW(SRC_W_DEFAULT);
              try { localStorage.setItem(SRC_W_KEY, String(SRC_W_DEFAULT)); } catch { /* 隐私模式 */ }
            }}
          />

          {/* 中：选中那条的正文（任务：md 渲染 / 实时编辑 + 携带附件；附件：预览 + ack 状态） */}
          <div className="source-view-pane">
            {!selected ? (
              <div className="hint pad">左边选一条看内容。</div>
            ) : (
              <>
                <div className="source-view-head">
                  <strong className="grow source-view-title" title={titleOf(selected)}>{titleOf(selected)}</strong>
                  {selected.superseded ? <span className="tag bad">已被取代</span> : null}
                  {kindOf(selected) === 'task' ? (
                    <Copyable className="tag" text={expandTaskText(String(selected.text || ''))} title="点击复制任务原文（@ 提及已转为纯文本）"><Icon name="copy" size="sm" /></Copyable>
                  ) : null}
                  <button type="button" className="btn small ghost icon-btn" onClick={() => void removeSel()} title="从袋里移除" aria-label="移除"><Icon name="x" size="sm" /></button>
                </div>

                <div className="source-view-body">
                  {kindOf(selected) === 'task' ? (
                    <CommandPanel
                      item={selected}
                      items={items}
                      fileRecords={files}
                      byId={byId}
                      onPatch={(patch) => patchCommandItem(String(selected.id || ''), patch)}
                      onEdit={(text) => editCommandItem(String(selected.id || ''), text)}
                      onOpenFile={(fid) => setSelId(fid)}
                      expandText={expandTaskText}
                      onSendToDsh={entryId && fieldDef ? async () => {
                        if (!fieldCtx) return false;
                        const res = await sendPromptToDsh(buildFieldScenarioPrompt(fieldCtx, scenarioOpts, {
                          id: String(selected.id || ''),
                          text: expandTaskText(String(selected.text || selected.name || '')),
                        }), { entryId: String(entryId) });
                        if (!res.ok) toast(`交给 DSH 失败：${res.error || '未知错误'}`, 'bad');
                        return res.ok;
                      } : undefined}
                    />
                  ) : null}

                  {kindOf(selected) === 'file' ? (
                    <div className="source-file-view">
                      <div className="source-file-head">
                        <span className={`tag cmd-status ${fileStatus(selected)}`}>{FILE_STATUS_LABEL[fileStatus(selected)]}</span>
                        {selected.ackAt ? <span className="hint">入袋回执 {fmtTime(selected.ackAt)}</span> : null}
                        <span className="grow" />
                        {fileStatus(selected) === 'done' ? (
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => void patchFileItem(String(selected.id), { status: 'pending', doneAt: '' })}
                            title="改回「已收下」待处理"
                          >
                            改回待处理
                          </button>
                        ) : fileStatus(selected) === 'deleted' ? (
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => void patchFileItem(String(selected.id), { status: 'pending', doneAt: '' })}
                            title="从已删除找回为「已收下」待处理"
                          >
                            恢复为已收下
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => void patchFileItem(String(selected.id), { status: 'done', doneAt: new Date().toISOString() })}
                            title="人工标记这个附件已完成"
                          >
                            标记已完成
                          </button>
                        )}
                      </div>
                      {fileRec ? (
                        <div className="stack">
                          {fileRec.isImage ? (
                            <img src={fileRec.url} alt={fileRec.name} className="source-preview-img" />
                          ) : (
                            <div className="block">{fileRec.name}</div>
                          )}
                          <div className="hint">{fileRec.name}{fileRec.bytes ? ` · ${fmtBytes(fileRec.bytes)}` : ''}</div>
                          <div className="rowgap">
                            <a className="btn small ghost icon-btn" href={fileRec.downloadUrl || fileRec.url} download title="下载" aria-label="下载附件"><Icon name="download" size="sm" /></a>
                            <Copyable className="btn small ghost icon-btn" text={fileRec.path || ''} title="点击复制物理路径"><Icon name="copy" size="sm" /></Copyable>
                          </div>
                        </div>
                      ) : (
                        <div className="hint bad">附件 {selected.fileId} 不在库里了（可能已在附件中心删除）。</div>
                      )}
                      {ownerTask ? (
                        <div className="hint source-file-owner">
                          这条附件由任务「{titleOf(ownerTask)}」携带：任务完成（已执行）时它一起完成，任务退回待领取时它退回待处理。
                          <button type="button" className="btn small ghost" onClick={() => setSelId(String(ownerTask.id))}>看这条任务</button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {selected.note ? <div className="hint">备注：{selected.note}</div> : null}
                  {selected.mapped?.length ? (
                    <div className="hint">已整理到字段：{selected.mapped.join('、')}</div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>
        {showHistory && entryId ? (
          <div className="source-history-layer">
            <TaskHistory entryId={String(entryId)} onBack={() => setShowHistory(false)} />
          </div>
        ) : null}
      </Peek>
    </>
  );
}
