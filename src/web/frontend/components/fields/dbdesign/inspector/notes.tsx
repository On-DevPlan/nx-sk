// dbdesign 评论列表（任务 #143 / #144 / #147）：用户评论与 AI 评论分开渲染，
// 列表带 filter + 拖拽手柄 + 末行添加；每条评论的操作走 SVG 图标，删除直接做并给撤回。
import { useMemo, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import {
  noteScopeLabel, notesFor,
} from '../../../../../../shared/fields/dbdesign/index.ts';
import { notePrompt } from '../../../../../../shared/fields/dbdesign/prompt.ts';
import type { NotePromptContext } from '../../../../../../shared/fields/dbdesign/prompt.ts';
import type {
  DbDesignDoc, DbDesignNote, DbDesignNoteKind, DbDesignTable, DbDesignColumn,
} from '../../../../../../shared/fields/types.ts';
import { copyText } from '../../../ui/index.tsx';
import { useStore } from '../../../../store.tsx';
import { Icon } from '../../../../asset/icon/index.tsx';
import { addNote, removeNote, reorderNotes } from '../ops.ts';
import { Grip, IconAct, useDragReorder, useFilter } from './shared.tsx';

type DragProps = {
  draggable: boolean;
  onDragStart: (e: ReactDragEvent) => void;
  onDragOver: (e: ReactDragEvent) => void;
  onDragEnd: () => void;
  onDrop: (e: ReactDragEvent) => void;
  className: string;
};

interface NotesProps {
  doc: DbDesignDoc;
  table?: DbDesignTable | null;
  column?: DbDesignColumn | null;
  promptCtx: NotePromptContext;
  onChange: (doc: DbDesignDoc) => void;
  /** 删除进回收箱并给「撤回」toast（与表 / 列删除共用同一条链）。 */
  onTrash: (label: string, before: DbDesignDoc, after: DbDesignDoc) => void;
  /** 有 tableId 的评论可定位到对象（画布选中）。 */
  onGoto?: (tableId: string, columnId?: string) => void;
  /** 整张设计级评论：标题与提示语不同。 */
  global?: boolean;
}

/**
 * 评论列表：一段 filter、一组评论（用户在前、AI 在后）、末行添加（textarea + 按钮）。
 * `key` 由调用方给（换选中对象时重置输入），这里不自己持有选中态。
 */
export function NotesSection({ doc, table, column, promptCtx, onChange, onTrash, onGoto, global }: NotesProps) {
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'table' | 'column'>(column ? 'column' : 'table');
  const effectiveScope = column ? scope : 'table';
  const columnId = effectiveScope === 'column' && column ? column.id : null;

  const userNotes = useMemo(() => (
    global ? doc.notes : notesFor(doc, table?.id ?? '', columnId)
  ), [doc, table?.id, columnId, global]);
  const aiNotes = useMemo(() => (
    global ? doc.aiNotes : notesFor(doc, table?.id ?? '', columnId, 'ai')
  ), [doc, table?.id, columnId, global]);
  // 顺序就是存储顺序（用户评论在前、AI 评论在后，各自数组内可拖拽换序）；
  // 新评论追加在末尾，筛选只影响显示，不改变存储顺序。
  const all = useMemo(() => [
    ...userNotes.map((note) => ({ kind: 'user' as const, note })),
    ...aiNotes.map((note) => ({ kind: 'ai' as const, note })),
  ], [userNotes, aiNotes]);
  const { filter, filtered } = useFilter(all, ({ note }) => `${note.text} ${noteScopeLabel(doc, note)}`);
  // 拖拽换序：只换同一种评论在各自数组里的位置（用户 / AI 两类不混排）。
  const reorder = useDragReorder((from, to) => {
    const a = filtered[from];
    const b = filtered[to];
    if (!a || !b || a.kind !== b.kind) return;
    const source = a.kind === 'ai' ? doc.aiNotes : doc.notes;
    const fromIdx = source.findIndex((n) => n.id === a.note.id);
    const toIdx = source.findIndex((n) => n.id === b.note.id);
    if (fromIdx < 0 || toIdx < 0) return;
    onChange(reorderNotes(doc, a.kind, fromIdx, toIdx));
  });

  // 删除 = 整份 doc 快照撤回 + 回收箱条目（与表 / 列删除同一条链）。
  const remove = (note: DbDesignNote) => {
    const before = doc;
    const after = removeNote(doc, note.id);
    onChange(after);
    onTrash(`评论「${note.text.slice(0, 12)}」`, before, after);
  };

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    onChange(addNote(doc, body, table?.id, columnId));
    setText('');
  };

  const label = global ? '全部评论' : '评论';
  const placeholder = global
    ? '对整张设计写一条用户评论（AI 用 dbdesign get 就能读到）'
    : effectiveScope === 'column' && column
      ? `对 ${table?.name}.${column.name} 写一条用户评论`
      : `对表 ${table?.name} 写一条用户评论`;

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>{label}</strong>
        <span className="dbd-muted">
          {all.length} 条{aiNotes.length ? `（用户 ${userNotes.length} · AI ${aiNotes.length}）` : ''}
        </span>
      </div>
      {column && !global ? (
        <div className="dbd-seg" aria-label="评论范围">
          <button type="button" className={effectiveScope === 'table' ? 'on' : ''} onClick={() => setScope('table')}>整张表</button>
          <button type="button" className={effectiveScope === 'column' ? 'on' : ''} onClick={() => setScope('column')}>这一列</button>
        </div>
      ) : null}
      {filter}
      <div className="dbd-note-list dbd-list">
        {filtered.length === 0 ? <div className="dbd-muted">没有匹配的评论。</div> : null}
        {filtered.map(({ kind, note }, i) => (
          <NoteCard
            key={`${kind}:${note.id}`}
            kind={kind}
            doc={doc}
            note={note}
            promptCtx={promptCtx}
            drag={reorder.dragProps(i)}
            onRemove={() => remove(note)}
            {...(global && note.tableId && onGoto ? {
              onGoto: () => onGoto(note.tableId!, note.columnId),
            } : {})}
          />
        ))}
        {/* 列表最后一个元素：添加评论 */}
        <div className="dbd-list-add">
          <textarea
            className="input dbd-note-input"
            value={text}
            placeholder={placeholder}
            aria-label="新评论"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
          />
          <div className="dbd-insp-actions">
            <button type="button" className="btn small" onClick={submit} disabled={!text.trim()}>
              <Icon name="plus" size="sm" />添加评论
            </button>
            <span className="dbd-muted">Ctrl/⌘ + Enter</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function NoteCard({ kind, doc, note, promptCtx, drag, onRemove, onGoto }: {
  kind: DbDesignNoteKind;
  doc: DbDesignDoc;
  note: DbDesignNote;
  promptCtx: NotePromptContext;
  drag: DragProps;
  onRemove: () => void;
  onGoto?: () => void;
}) {
  const { toast } = useStore();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyText(notePrompt(doc, note, promptCtx));
    if (!ok) { toast('复制失败：浏览器拒绝了剪贴板访问', 'bad'); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast('已复制给 AI 的提示词（含定位与读命令；面板里没保存的改动 AI 读不到）');
  };
  return (
    <div
      className={`dbd-note dbd-note-${kind}${drag.className}`}
      data-kind={kind}
      draggable={drag.draggable}
      onDragStart={drag.onDragStart}
      onDragOver={drag.onDragOver}
      onDragEnd={drag.onDragEnd}
      onDrop={drag.onDrop}
    >
      <div className="dbd-note-head">
        <Grip label="拖拽调整评论顺序" />
        <span className={`dbd-note-tag ${kind}`} title={kind === 'ai' ? 'AI 生成的评论（aiNotes）' : '用户评论（notes）'}>
          {kind === 'ai' ? 'AI' : '我'}
        </span>
        <span className="dbd-note-scope">{noteScopeLabel(doc, note)}</span>
        <IconAct name="trash" label="删除这条评论" onClick={onRemove} />
      </div>
      <p>{note.text}</p>
      {note.at ? <small>{note.at.replace('T', ' ').slice(0, 19)}</small> : null}
      <div className="dbd-note-acts">
        {kind === 'user' ? (
          <IconAct
            name="copy"
            label={copied ? '已复制' : '复制给 AI'}
            onClick={() => void copy()}
          />
        ) : null}
        {onGoto ? <IconAct name="arrow-right" label="定位到对象" onClick={onGoto} /> : null}
      </div>
    </div>
  );
}
