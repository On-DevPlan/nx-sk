// dbdesign 的右侧检查器：选中表 / 列后改属性、看评论、写评论、导出 SQL。
//
// 评论是这块的核心（任务 #131 的原话：「支持我对表添加评论，然后 AI 支持查看这个字段的方式
// 查看我的评论，然后进行相关的修复」）：人在这里写，AI 用 `dbdesign get` 读同一份 notes。
// 任务 #136 补上「复制给 AI」：每条用户评论一个按钮，复制的是**能一次命中的提示词**
// （定位符 + `dbdesign get --note <id>` + 评论原文），措辞只在 shared/fields/dbdesign/prompt.ts 里有一份。
// 任务 #143：用户评论（notes）与 AI 评论（aiNotes）是不同 JSON 字段，UI 上分开展示：
// 用户评论带「我」标 + 可复制给 AI；AI 评论带「AI」标 + 虚线卡片，不给「复制给 AI」。
import { useMemo, useState } from 'react';
import {
  DBDESIGN_DIALECTS, DIALECT_LABELS, exportDdl, noteScopeLabel, notesFor,
} from '../../../../../shared/fields/dbdesign/index.ts';
import { notePrompt, notePromptBrief } from '../../../../../shared/fields/dbdesign/prompt.ts';
import type { NotePromptContext } from '../../../../../shared/fields/dbdesign/prompt.ts';
import type {
  DbDesignColumn, DbDesignDoc, DbDesignNote, DbDesignNoteKind, DbDesignTable,
} from '../../../../../shared/fields/types.ts';
import { api } from '../../../api/client.ts';
import { useStore } from '../../../store.tsx';
import { copyText } from '../../ui/index.tsx';
import type { Selection } from './canvas.tsx';
import {
  addColumn, addNote, patchColumn, patchTable, removeColumn, removeNote, removeTable, setDialect, setTitle,
} from './ops.ts';

/** 外键级联动作的可选值（存大写关键字，导出原样拼回 `ON DELETE …`）。 */
const FK_ACTIONS = ['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION'];

interface InspectorProps {
  doc: DbDesignDoc;
  selection: Selection;
  onChange: (doc: DbDesignDoc) => void;
  onSelect: (sel: Selection) => void;
  /** 进入连线模式（选中列 → 点「加外键」→ 画布上点目标列）。 */
  onStartLink: (columnId: string) => void;
  /** 拼「复制给 AI」提示词用的定位上下文（条目 / 字段）。 */
  promptCtx: NotePromptContext;
}

export function DbInspector({ doc, selection, onChange, onSelect, onStartLink, promptCtx }: InspectorProps) {
  const table = selection ? doc.tables.find((t) => t.id === selection.tableId) || null : null;
  const column = table && selection?.kind === 'column'
    ? table.columns.find((c) => c.id === selection.columnId) || null
    : null;

  return (
    <div className="dbd-inspector">
      <div className="dbd-insp-sec">
        <label className="dbd-field">
          <span>设计名</span>
          <input
            className="input"
            value={doc.title || ''}
            placeholder="未命名设计"
            onChange={(e) => onChange(setTitle(doc, e.target.value))}
          />
        </label>
        <label className="dbd-field">
          <span>导出方言</span>
          <select
            className="input"
            value={doc.dialect}
            onChange={(e) => onChange(setDialect(doc, e.target.value as DbDesignDoc['dialect']))}
          >
            {DBDESIGN_DIALECTS.map((d) => <option key={d} value={d}>{DIALECT_LABELS[d]}</option>)}
          </select>
        </label>
      </div>

      {!table ? (
        <>
          <div className="dbd-insp-hint">点一张表或一列改属性、写评论；也可以在下面给整张设计留言。</div>
          <GlobalNotesSection doc={doc} promptCtx={promptCtx} onChange={onChange} onSelect={onSelect} />
        </>
      ) : (
        <>
          <TableSection doc={doc} table={table} onChange={onChange} onSelect={onSelect} />
          {column ? (
            <ColumnSection doc={doc} column={column} onChange={onChange} onStartLink={onStartLink} />
          ) : null}
          {/* key：换选中对象（表 ↔ 列）时重置评论区的输入与范围，默认挂在新选中的列上。 */}
          <NotesSection
            key={column ? `${table.id}:${column.id}` : table.id}
            doc={doc}
            table={table}
            column={column}
            promptCtx={promptCtx}
            onChange={onChange}
          />
        </>
      )}

      <ImportSection dialect={doc.dialect} onChange={onChange} />
      <DdlSection doc={doc} />
    </div>
  );
}

function TableSection({ doc, table, onChange, onSelect }: {
  doc: DbDesignDoc; table: DbDesignTable; onChange: (d: DbDesignDoc) => void; onSelect: (s: Selection) => void;
}) {
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>表</strong>
        <button
          type="button"
          className="btn small ghost"
          onClick={() => { onChange(removeTable(doc, table.id)); onSelect(null); }}
          title="删掉这张表（引用它的外键一并摘掉）"
        >
          删除表
        </button>
      </div>
      <label className="dbd-field">
        <span>表名</span>
        <input className="input" value={table.name} onChange={(e) => onChange(patchTable(doc, table.id, { name: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>表注释</span>
        <input
          className="input"
          value={table.comment || ''}
          placeholder="这张表是干什么的（会导出成表注释）"
          onChange={(e) => onChange(patchTable(doc, table.id, { comment: e.target.value }))}
        />
      </label>
      <div className="dbd-insp-actions">
        <button type="button" className="btn small" onClick={() => { const res = addColumn(doc, table.id); if (res) onChange(res.doc); }}>加一列</button>
      </div>
      <div className="dbd-col-list">
        {table.columns.map((c) => (
          <button
            key={c.id}
            type="button"
            className="dbd-col-chip"
            onClick={() => onSelect({ kind: 'column', tableId: table.id, columnId: c.id })}
          >
            <span>{c.name}</span>
            <small>{c.type}</small>
          </button>
        ))}
      </div>
      <UniqueKeysSection doc={doc} table={table} onChange={onChange} />
    </div>
  );
}

/**
 * 复合唯一约束（任务 #138）：`UNIQUE (doc_id, chunk_id)` 这类联合唯一在关联表 / RAG 切片表上很常见。
 *
 * 单列唯一用列的「唯一」勾选框；这里只管**多列**。选列 → 加一条；每条的列名点一下可切换。
 * 值里存列名（不是 id），改列名会让约束失配——问题清单会报「引用了不存在的列」。
 */
function UniqueKeysSection({ doc, table, onChange }: {
  doc: DbDesignDoc; table: DbDesignTable; onChange: (d: DbDesignDoc) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const keys = table.uniqueKeys ?? [];
  const toggle = (name: string) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>复合唯一</strong>
        <span className="dbd-muted">{keys.length} 组</span>
      </div>
      {keys.length === 0 ? (
        <div className="dbd-muted">没有。单列唯一用下面「列」里的勾选框；多列联合唯一在这里加。</div>
      ) : null}
      {keys.map((cols, i) => (
        <div key={`${cols.join('+')}-${i}`} className="dbd-uk">
          <span className="dbd-uk-cols">UNIQUE ({cols.join(', ')})</span>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => onChange(patchTable(doc, table.id, { uniqueKeys: keys.filter((_, j) => j !== i) }))}
            title="删掉这组复合唯一"
          >×</button>
        </div>
      ))}
      <div className="dbd-uk-pick">
        {table.columns.map((c) => (
          <label key={c.id} className={`dbd-uk-opt${picked.includes(c.name) ? ' on' : ''}`}>
            <input type="checkbox" checked={picked.includes(c.name)} onChange={() => toggle(c.name)} />
            {c.name}
          </label>
        ))}
      </div>
      <div className="dbd-insp-actions">
        <button
          type="button"
          className="btn small"
          disabled={picked.length < 2}
          onClick={() => {
            // 按表里列的顺序存（DDL 里写出来的顺序稳定，也便于比对去重）。
            const ordered = table.columns.map((c) => c.name).filter((n) => picked.includes(n));
            onChange(patchTable(doc, table.id, { uniqueKeys: [...keys, ordered] }));
            setPicked([]);
          }}
        >加一组（选 2 列以上）</button>
      </div>
    </div>
  );
}

function ColumnSection({ doc, column, onChange, onStartLink }: {
  doc: DbDesignDoc; column: DbDesignColumn;
  onChange: (d: DbDesignDoc) => void; onStartLink: (columnId: string) => void;
}) {
  const target = column.ref ? doc.tables.find((t) => t.id === column.ref!.table) : null;
  const targetCol = target?.columns.find((c) => c.id === column.ref!.column);
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>列</strong>
        <button
          type="button"
          className="btn small ghost"
          onClick={() => onChange(removeColumn(doc, column.id))}
          title="删掉这一列（引用它的外键一并摘掉）"
        >
          删除列
        </button>
      </div>
      <label className="dbd-field">
        <span>列名</span>
        <input className="input" value={column.name} onChange={(e) => onChange(patchColumn(doc, column.id, { name: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>类型</span>
        <input className="input" value={column.type} onChange={(e) => onChange(patchColumn(doc, column.id, { type: e.target.value }))} />
      </label>
      <label className="dbd-field">
        <span>默认值</span>
        <input
          className="input"
          value={column.default || ''}
          placeholder="如 now() / 0"
          onChange={(e) => onChange(patchColumn(doc, column.id, { default: e.target.value }))}
        />
      </label>
      <label className="dbd-field">
        <span>列注释</span>
        <input
          className="input"
          value={column.comment || ''}
          placeholder="这一列是什么（会导出成列注释）"
          onChange={(e) => onChange(patchColumn(doc, column.id, { comment: e.target.value }))}
        />
      </label>
      <div className="dbd-flags">
        <label><input type="checkbox" checked={!!column.pk} onChange={(e) => onChange(patchColumn(doc, column.id, { pk: e.target.checked }))} /> 主键</label>
        <label><input type="checkbox" checked={column.nullable === false} onChange={(e) => onChange(patchColumn(doc, column.id, { nullable: !e.target.checked }))} /> 非空</label>
        <label><input type="checkbox" checked={!!column.unique} onChange={(e) => onChange(patchColumn(doc, column.id, { unique: e.target.checked }))} /> 唯一</label>
      </div>
      <div className="dbd-insp-actions">
        {column.ref ? (
          <>
            <span className="dbd-fk-tag">外键 → {target?.name || column.ref.table}.{targetCol?.name || column.ref.column}</span>
            <button type="button" className="btn small ghost" onClick={() => onChange(patchColumn(doc, column.id, { ref: undefined }))}>解除</button>
          </>
        ) : (
          <button type="button" className="btn small" onClick={() => onStartLink(column.id)}>加外键</button>
        )}
      </div>
      {column.ref ? (
        <div className="dbd-fk-actions">
          <label className="dbd-field">
            <span>ON DELETE</span>
            <select
              className="input"
              value={column.ref.onDelete || ''}
              onChange={(e) => onChange(patchColumn(doc, column.id, {
                ref: { ...column.ref!, ...(e.target.value ? { onDelete: e.target.value } : { onDelete: undefined }) },
              }))}
            >
              <option value="">（默认）</option>
              {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="dbd-field">
            <span>ON UPDATE</span>
            <select
              className="input"
              value={column.ref.onUpdate || ''}
              onChange={(e) => onChange(patchColumn(doc, column.id, {
                ref: { ...column.ref!, ...(e.target.value ? { onUpdate: e.target.value } : { onUpdate: undefined }) },
              }))}
            >
              <option value="">（默认）</option>
              {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}

function NotesSection({ doc, table, column, promptCtx, onChange }: {
  doc: DbDesignDoc; table: DbDesignTable; column: DbDesignColumn | null;
  promptCtx: NotePromptContext; onChange: (d: DbDesignDoc) => void;
}) {
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'table' | 'column'>(column ? 'column' : 'table');
  // 选中列时默认挂列上；切到表级随时可改。列被删后回落到表级。
  const effectiveScope = column ? scope : 'table';
  const columnId = effectiveScope === 'column' && column ? column.id : null;
  const notes = useMemo(
    () => notesFor(doc, table.id, columnId),
    [doc, table.id, columnId],
  );
  const aiNotes = useMemo(
    () => notesFor(doc, table.id, columnId, 'ai'),
    [doc, table.id, columnId],
  );
  const tableNotes = useMemo(() => notesFor(doc, table.id, null), [doc, table.id]);
  const tableAiNotes = useMemo(() => notesFor(doc, table.id, null, 'ai'), [doc, table.id]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    const next = addNote(doc, body, table.id, columnId);
    onChange(next);
    setText('');
  };

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>评论</strong>
        <span className="dbd-muted">
          {tableNotes.length} 条{tableAiNotes.length ? ` · AI ${tableAiNotes.length} 条` : ''}
        </span>
      </div>
      {column ? (
        <div className="dbd-seg">
          <button type="button" className={effectiveScope === 'table' ? 'on' : ''} onClick={() => setScope('table')}>整张表</button>
          <button type="button" className={effectiveScope === 'column' ? 'on' : ''} onClick={() => setScope('column')}>这一列</button>
        </div>
      ) : null}
      <div className="dbd-note-list">
        {notes.length === 0 ? <div className="dbd-muted">还没有评论。写一句，AI 用 dbdesign get 就能读到。</div> : null}
        {notes.map((n) => (
          <NoteCard key={n.id} kind="user" doc={doc} note={n} promptCtx={promptCtx} onRemove={() => onChange(removeNote(doc, n.id))} />
        ))}
      </div>
      {aiNotes.length ? (
        <>
          <div className="dbd-note-sub"><span className="dbd-note-tag ai">AI</span> AI 评论 <span className="dbd-muted">{aiNotes.length} 条</span></div>
          <div className="dbd-note-list">
            {aiNotes.map((n) => (
              <NoteCard key={n.id} kind="ai" doc={doc} note={n} promptCtx={promptCtx} onRemove={() => onChange(removeNote(doc, n.id))} />
            ))}
          </div>
        </>
      ) : null}
      <textarea
        className="input dbd-note-input"
        value={text}
        placeholder={effectiveScope === 'column' && column ? `对 ${table.name}.${column.name} 写一条用户评论` : `对表 ${table.name} 写一条用户评论`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
      />
      <div className="dbd-insp-actions">
        <button type="button" className="btn small" onClick={submit} disabled={!text.trim()}>添加评论</button>
        <span className="dbd-muted">Ctrl/⌘ + Enter</span>
      </div>
    </div>
  );
}

/**
 * 一条评论（任务 #136）：正文 + 「复制给 AI」+ 可选的「定位到对象」+ 删除。
 *
 * 复制的是**能一次命中的提示词**（见 shared/fields/dbdesign/prompt.ts）：条目 / 字段 / 位置 /
 * 评论 id / 原文，外加一条 `dbdesign get --note <id>` 读命令。只复制一句「看我的评论」，
 * AI 还得自己翻十条评论猜是哪条。
 */
function NoteCard({ kind, doc, note, promptCtx, onRemove, onGoto }: {
  /** 用户评论（notes）或 AI 评论（aiNotes）：结构相同但 JSON 字段与 UI 样式都不同。 */
  kind: DbDesignNoteKind;
  doc: DbDesignDoc;
  note: DbDesignNote;
  promptCtx: NotePromptContext;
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
    <div className={`dbd-note dbd-note-${kind}`} data-kind={kind}>
      <div className="dbd-note-head">
        <span className={`dbd-note-tag ${kind}`} title={kind === 'ai' ? 'AI 生成的评论（aiNotes）' : '用户评论（notes）'}>
          {kind === 'ai' ? 'AI' : '我'}
        </span>
        <span className="dbd-note-scope">{noteScopeLabel(doc, note)}</span>
        <button type="button" className="btn small ghost" onClick={onRemove} title="删除这条评论">×</button>
      </div>
      <p>{note.text}</p>
      {note.at ? <small>{note.at.replace('T', ' ').slice(0, 19)}</small> : null}
      <div className="dbd-note-acts">
        {kind === 'user' ? (
          <button
            type="button"
            className="dbd-note-act"
            onClick={() => void copy()}
            title={`复制一段可直接发给 AI 的提示词：${notePromptBrief(doc, note)}`}
          >{copied ? '已复制' : '复制给 AI'}</button>
        ) : null}
        {onGoto ? <button type="button" className="dbd-note-act" onClick={onGoto}>定位到对象</button> : null}
      </div>
    </div>
  );
}

function GlobalNotesSection({ doc, promptCtx, onChange, onSelect }: {
  doc: DbDesignDoc; promptCtx: NotePromptContext;
  onChange: (d: DbDesignDoc) => void; onSelect: (s: Selection) => void;
}) {
  const [text, setText] = useState('');
  // 全部评论 = 用户评论（notes）+ AI 评论（aiNotes），按时间倒序合并成一条时间线；
  // 两类卡片用不同 kind / 样式渲染（任务 #143），不混成同一种外观。
  const items = [...doc.notes.map((note) => ({ kind: 'user' as const, note })),
    ...doc.aiNotes.map((note) => ({ kind: 'ai' as const, note }))]
    .sort((a, b) => String(b.note.at || '').localeCompare(String(a.note.at || '')));
  const userCount = doc.notes.length;
  const aiCount = doc.aiNotes.length;
  const submit = () => {
    const body = text.trim();
    if (!body) return;
    onChange(addNote(doc, body));
    setText('');
  };
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>全部评论</strong>
        <span className="dbd-muted">
          {items.length} 条{aiCount ? `（用户 ${userCount} · AI ${aiCount}）` : ''}
        </span>
      </div>
      {items.length === 0 ? <div className="dbd-muted">还没有评论。给整张设计写一句，或在画布上选中表/列写批注。</div> : null}
      <div className="dbd-note-list">
        {items.map(({ kind, note: n }) => (
          <NoteCard
            key={`${kind}:${n.id}`}
            kind={kind}
            doc={doc}
            note={n}
            promptCtx={promptCtx}
            onRemove={() => onChange(removeNote(doc, n.id))}
            {...(n.tableId ? {
              onGoto: () => onSelect(n.columnId
                ? { kind: 'column', tableId: n.tableId!, columnId: n.columnId }
                : { kind: 'table', tableId: n.tableId! }),
            } : {})}
          />
        ))}
      </div>
      <textarea
        className="input dbd-note-input"
        value={text}
        placeholder="对整张设计写一条用户评论（AI 用 dbdesign get 就能读到）"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
      />
      <div className="dbd-insp-actions">
        <button type="button" className="btn small" onClick={submit} disabled={!text.trim()}>添加评论</button>
        <span className="dbd-muted">Ctrl/⌘ + Enter</span>
      </div>
    </div>
  );
}

/**
 * 「从 SQL 生成」（任务 #137）：预览与替换都走服务端 `dbdesign parse`（AST 识别）。
 *
 * 前端不打包 SQL 解析器：识别规则只有服务端一份，预览与真正导入因此不可能给出不同结果。
 * 解析失败（不是 SQL / 语法不认识）在面板里报错，不静默替换画布。
 */
function ImportSection({ dialect, onChange }: {
  dialect: DbDesignDoc['dialect']; onChange: (d: DbDesignDoc) => void;
}) {
  const { toast } = useStore();
  const [open, setOpen] = useState(false);
  const [sql, setSql] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    doc: DbDesignDoc;
    tables: number;
    columns: number;
    foreignKeys: number;
    comments: number;
    warnings: string[];
  } | null>(null);

  const parse = async (): Promise<typeof preview> => {
    setBusy(true);
    try {
      const r = await api<{
        doc: DbDesignDoc;
        tables: number;
        columns: number;
        stats: { foreignKeys: number; comments: number };
        warnings: string[];
      }>('/api/dbdesign/parse', { method: 'POST', body: { sql, dialect } });
      const next = {
        doc: r.doc,
        tables: r.tables,
        columns: r.columns,
        foreignKeys: r.stats.foreignKeys,
        comments: r.stats.comments,
        warnings: r.warnings,
      };
      setPreview(next);
      return next;
    } catch (e) {
      toast(`识别失败：${(e as Error).message}`, 'bad');
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>从 SQL 生成</strong>
        <button type="button" className="btn small ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? '收起' : '展开'}
        </button>
      </div>
      {open ? (
        <>
          <textarea
            className="input dbd-import-sql"
            value={sql}
            placeholder={'粘贴建表脚本（pg_dump / mysqldump 的整段也能认）：\nCREATE TABLE users (id bigserial PRIMARY KEY, email varchar(255) NOT NULL UNIQUE);\nALTER TABLE posts ADD CONSTRAINT fk_posts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;\nCOMMENT ON TABLE users IS \'账号\';'}
            onChange={(e) => { setSql(e.target.value); setPreview(null); }}
          />
          <div className="dbd-insp-actions">
            <button type="button" className="btn small" onClick={() => void parse()} disabled={!sql.trim() || busy}>
              {busy ? '识别中…' : '预览'}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={!sql.trim() || busy}
              onClick={() => {
                void (async () => {
                  const r = preview ?? await parse();
                  if (!r || !r.doc.tables.length) return;
                  onChange(r.doc);
                  setOpen(false);
                  setSql('');
                  setPreview(null);
                })();
              }}
            >替换当前画布</button>
            <span className="dbd-muted">建表 / ALTER / COMMENT ON / CREATE INDEX 都会认</span>
          </div>
          {preview ? (
            <div className="dbd-import-preview">
              {preview.tables} 表 / {preview.columns} 列 / {preview.foreignKeys} 外键 / {preview.comments} 注释
              {preview.warnings.length ? <ul>{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function DdlSection({ doc }: { doc: DbDesignDoc }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ddl = useMemo(() => (open ? exportDdl(doc) : null), [open, doc]);

  const copy = async () => {
    if (!ddl) return;
    try {
      await navigator.clipboard.writeText(ddl.sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };

  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>导出建表语句</strong>
        <button type="button" className="btn small ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? '收起' : '展开'}
        </button>
      </div>
      {open && ddl ? (
        <>
          <div className="dbd-ddl-meta">
            <span>{DIALECT_LABELS[ddl.dialect]} · {ddl.tables} 表 / {ddl.columns} 列</span>
            <button type="button" className="btn small ghost" onClick={() => void copy()}>{copied ? '已复制' : '复制 SQL'}</button>
          </div>
          {ddl.warnings.length ? (
            <ul className="dbd-ddl-warn">{ddl.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          ) : null}
          <pre className="dbd-ddl">{ddl.sql}</pre>
        </>
      ) : null}
    </div>
  );
}
