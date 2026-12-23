// dbdesign 设置视图（任务 #144）：低频操作收进第二层，主视图只留高频的表/列/评论。
// 含「从 SQL 生成」「导出建表语句」「复合唯一」「表的列表（filter + 手柄 + 末行添加）」「回收箱」。
import { useMemo, useState } from 'react';
import {
  DIALECT_LABELS, exportDdl,
} from '../../../../../../shared/fields/dbdesign/index.ts';
import { appendDbDesign } from '../../../../../../shared/fields/dbdesign/merge.ts';
import type { DbDesignDoc, DbDesignTable } from '../../../../../../shared/fields/types.ts';
import { api } from '../../../../api/client.ts';
import { Icon } from '../../../../asset/icon/index.tsx';
import { useStore } from '../../../../store.tsx';
import type { Selection } from '../canvas.tsx';
import { addTable, patchTable, reorderTables } from '../ops.ts';
import { Grip, IconAct, useDragReorder, useFilter } from './shared.tsx';
import { DesignMetaSection } from './tables.tsx';

export interface TrashItem {
  id: string;
  label: string;
  before: DbDesignDoc;
  after: DbDesignDoc;
}

export function SettingsSections({ doc, trash, onChange, onSelect, onRestore, onBack }: {
  doc: DbDesignDoc;
  trash: TrashItem[];
  onChange: (doc: DbDesignDoc) => void;
  onSelect: (sel: Selection) => void;
  onRestore: (item: TrashItem) => void;
  onBack: () => void;
}) {
  const tableFilter = useFilter(doc.tables, (t) => `${t.name} ${t.comment || ''}`);
  const reorder = useDragReorder((from, to) => onChange(reorderTables(doc, tableFilter.indices[from], tableFilter.indices[to])));

  return (
    <div className="dbd-inspector dbd-settings">
      <div className="dbd-insp-sec">
        <div className="dbd-insp-head">
          <IconAct name="chevron" label="返回设计" onClick={onBack} kind="dbd-back" />
          <strong>设置</strong>
        </div>
      </div>
      <DesignMetaSection doc={doc} onChange={onChange} />

      {/* 表的列表：filter + 拖拽手柄 + 每行的选择/删除 + 末行添加 */}
      <div className="dbd-insp-sec">
        <div className="dbd-insp-head"><strong>表</strong><span className="dbd-muted">{doc.tables.length} 张</span></div>
        {tableFilter.filter}
        <div className="dbd-table-list dbd-list">
          {tableFilter.filtered.map((t, i) => (
            <div
              key={t.id}
              className={`dbd-table-row${reorder.dragProps(i).className}`}
              draggable={reorder.dragProps(i).draggable}
              onDragStart={reorder.dragProps(i).onDragStart}
              onDragOver={reorder.dragProps(i).onDragOver}
              onDragEnd={reorder.dragProps(i).onDragEnd}
              onDrop={reorder.dragProps(i).onDrop}
            >
              <Grip />
              <button type="button" className="dbd-col-pick" onClick={() => { onSelect({ kind: 'table', tableId: t.id }); onBack(); }} title={`选中 ${t.name}`}>
                <span>{t.name}</span><small>{t.columns.length} 列</small>
              </button>
            </div>
          ))}
          <button type="button" className="dbd-list-add" onClick={() => {
            const res = addTable(doc);
            onChange(res.doc);
            onSelect({ kind: 'table', tableId: res.table.id });
            onBack();
          }}><Icon name="plus" size="sm" />新建表</button>
        </div>
      </div>

      {/* 回收箱：本轮删除的地址，点撤回直接还原整份 doc 快照 */}
      <div className="dbd-insp-sec">
        <div className="dbd-insp-head"><strong>回收箱</strong><span className="dbd-muted">{trash.length} 项</span></div>
        {trash.length === 0 ? <div className="dbd-muted">空。删除的表 / 列 / 评论会出现在这里，可撤回。</div> : null}
        <div className="dbd-trash-list dbd-list">
          {trash.map((item) => (
            <div key={item.id} className="dbd-trash-row">
              <span className="dbd-note-scope">{item.label}</span>
              <IconAct name="undo" label="撤回这条删除" onClick={() => onRestore(item)} />
            </div>
          ))}
        </div>
      </div>

      <ImportSection doc={doc} onChange={onChange} />
      <DdlSection doc={doc} />
      <UniqueKeysSection doc={doc} onChange={onChange} />
      <div className="dbd-insp-sec"><button type="button" className="btn small ghost" onClick={onBack}>返回设计</button></div>
    </div>
  );
}

function ImportSection({ doc, onChange }: { doc: DbDesignDoc; onChange: (doc: DbDesignDoc) => void }) {
  const { toast } = useStore();
  const [open, setOpen] = useState(false);
  const [sql, setSql] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ doc: DbDesignDoc; tables: number; columns: number; foreignKeys: number; comments: number; warnings: string[] } | null>(null);
  const parse = async () => {
    setBusy(true);
    try {
      const r = await api<{
        doc: DbDesignDoc; tables: number; columns: number;
        stats: { foreignKeys: number; comments: number }; warnings: string[];
      }>('/api/dbdesign/parse', { method: 'POST', body: { sql, dialect: doc.dialect } });
      const next = { doc: r.doc, tables: r.tables, columns: r.columns, foreignKeys: r.stats.foreignKeys, comments: r.stats.comments, warnings: r.warnings };
      setPreview(next);
      return next;
    } catch (e) {
      toast(`识别失败：${(e as Error).message}`, 'bad');
      return null;
    } finally { setBusy(false); }
  };
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>从 SQL 生成</strong>
        <button type="button" className="btn small ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? '收起' : '展开'}</button>
      </div>
      {open ? (
        <>
          <textarea className="input dbd-import-sql" value={sql}
            placeholder={'粘贴建表脚本（pg_dump / mysqldump 的整段也能认）：\nCREATE TABLE users (id bigserial PRIMARY KEY, email varchar(255) NOT NULL UNIQUE);'}
            onChange={(e) => { setSql(e.target.value); setPreview(null); }} />
          <div className="dbd-insp-actions">
            <button type="button" className="btn small" onClick={() => void parse()} disabled={!sql.trim() || busy}>{busy ? '识别中…' : '预览'}</button>
            <button type="button" className="btn small" disabled={!sql.trim() || busy} onClick={() => {
              void (async () => {
                const r = preview ?? await parse();
                if (!r || !r.doc.tables.length) return;
                // 任务 #158：追加到现有画布后面，不覆盖已有表 / 列 / 评论。
                onChange(appendDbDesign(doc, r.doc));
                setOpen(false); setSql(''); setPreview(null);
              })();
            }}>追加到画布</button>
          </div>
          {preview ? (
            <div className="dbd-import-preview">
              {preview.tables} 表 / {preview.columns} 列 / {preview.foreignKeys} 外键 / {preview.comments} 注释 · 追加到现有画布（不覆盖）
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
    try { await navigator.clipboard.writeText(ddl.sql); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { setCopied(false); }
  };
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head">
        <strong>导出建表语句</strong>
        <button type="button" className="btn small ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? '收起' : '展开'}</button>
      </div>
      {open && ddl ? (
        <>
          <div className="dbd-ddl-meta">
            <span>{DIALECT_LABELS[ddl.dialect]} · {ddl.tables} 表 / {ddl.columns} 列</span>
            <button type="button" className="btn small ghost" onClick={() => void copy()}>{copied ? '已复制' : '复制 SQL'}</button>
          </div>
          {ddl.warnings.length ? <ul className="dbd-ddl-warn">{ddl.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
          <pre className="dbd-ddl">{ddl.sql}</pre>
        </>
      ) : null}
    </div>
  );
}

/** 复合唯一：第二层里挂到选中的表上（表格列表进设置视图时可选）。 */
function UniqueKeysSection({ doc, onChange }: { doc: DbDesignDoc; onChange: (doc: DbDesignDoc) => void }) {
  const [tableId, setTableId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const table = doc.tables.find((t) => t.id === tableId) || null;
  const keys = table?.uniqueKeys ?? [];
  const toggle = (name: string) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));
  return (
    <div className="dbd-insp-sec">
      <div className="dbd-insp-head"><strong>复合唯一</strong><span className="dbd-muted">{keys.length} 组</span></div>
      <select className="input" aria-label="选择表" value={tableId} onChange={(e) => { setTableId(e.target.value); setPicked([]); }}>
        <option value="">选一张表</option>
        {doc.tables.map((t: DbDesignTable) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {!table ? <div className="dbd-muted">先选一张表；单列唯一用列属性里的勾选框。</div> : null}
      {keys.map((cols, i) => (
        <div key={`${cols.join('+')}-${i}`} className="dbd-uk">
          <span className="dbd-uk-cols">UNIQUE ({cols.join(', ')})</span>
          {table ? (
            <IconAct name="x" label="删掉这组复合唯一" onClick={() => onChange(patchTable(doc, table.id, { uniqueKeys: keys.filter((_, j) => j !== i) }))} />
          ) : null}
        </div>
      ))}
      {table ? (
        <>
          <div className="dbd-uk-pick">
            {table.columns.map((c) => (
              <label key={c.id} className={`dbd-uk-opt${picked.includes(c.name) ? ' on' : ''}`}>
                <input type="checkbox" checked={picked.includes(c.name)} onChange={() => toggle(c.name)} />{c.name}
              </label>
            ))}
          </div>
          <button type="button" className="btn small" disabled={picked.length < 2} onClick={() => {
            const ordered = table.columns.map((c) => c.name).filter((n) => picked.includes(n));
            onChange(patchTable(doc, table.id, { uniqueKeys: [...keys, ordered] }));
            setPicked([]);
          }}>加一组（选 2 列以上）</button>
        </>
      ) : null}
    </div>
  );
}
