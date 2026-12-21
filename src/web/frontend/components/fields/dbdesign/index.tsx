// dbdesign 字段：主页只露一张摘要卡，画布全在 Peek 里（默认整页）。
//
// 与 artifact / quick 同一条产品纪律：条目页是一眼扫过的台账，设计图属于「临时深读」；
// 卡片报「N 表 / M 列 / 评论」，点开进入画布。画布与检查器都在 Peek 内，
// 数据流只有一条：本地 ops 改 doc → onChange 写回草稿（与其它字段同一条保存链）。
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DIALECT_LABELS, dbDesignProblems, dbDesignSummary, parseDbDesign,
} from '../../../../../shared/fields/dbdesign/index.ts';
import { layoutDesign } from '../../../../../shared/fields/dbdesign/layout.ts';
import type { DbDesignDoc } from '../../../../../shared/fields/types.ts';
import type { NotePromptContext } from '../../../../../shared/fields/dbdesign/prompt.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { CopyFieldRefButton } from '../../fieldInfo/CopyFieldRefButton.tsx';
import type { ControlProps } from '../types.ts';
import { DbCanvas, type Selection } from './canvas.tsx';
import { DEMO_RBAC } from './demo.ts';
import { DbInspector } from './inspector.tsx';
import { addTable, linkColumns, seedDoc } from './ops.ts';

function safeDoc(value: unknown): DbDesignDoc {
  try { return parseDbDesign(value); } catch { return parseDbDesign(null); }
}

export function DbDesignControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('dbdesign', 'fullpage'));
  const [doc, setDoc] = useState<DbDesignDoc>(() => safeDoc(value));
  const [selection, setSelection] = useState<Selection>(null);
  const [linking, setLinking] = useState<{ columnId: string } | null>(null);
  const lastValue = useRef<unknown>(value);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const emit = (next: DbDesignDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  };

  const problems = useMemo(() => dbDesignProblems(doc), [doc]);
  const columns = doc.tables.reduce((n, t) => n + t.columns.length, 0);
  const empty = doc.tables.length === 0 && doc.notes.length === 0;
  const label = def.label && def.label !== def.key ? def.label : (doc.title || '数据库设计');

  // 「复制给 AI」的定位上下文（任务 #136）：条目 id 来自 blockBoard 的 ctx，
  // 字段优先用 key（字段名可能重名，`dbdesign get --field` 遇到重名会报错）。
  const promptCtx = useMemo<NotePromptContext>(() => ({
    entryId: typeof ctx?.entryId === 'string' ? ctx.entryId : '',
    entryTitle: typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : '',
    fieldKey: String(def.key ?? ''),
    fieldLabel: String(def.label ?? ''),
  }), [ctx?.entryId, ctx?.entryTitle, def.key, def.label]);

  const start = () => {
    const next = empty ? seedDoc(doc.dialect) : doc;
    if (empty) emit(next);
    setOpen(true);
  };

  const loadDemo = () => {
    emit(DEMO_RBAC);
    setOpen(true);
  };

  if (empty) {
    return (
      <div className="dbd-empty">
        <span className="dbd-empty-icon" aria-hidden>▦</span>
        <span>还没有数据库设计。可以新建空画布，或载入 RBAC 示例（5 表 + 4 条外键 + 评论）。</span>
        <button type="button" className="btn small" onClick={loadDemo}>载入 RBAC 示例</button>
        <button type="button" className="btn small ghost" onClick={start}>新建空白画布</button>
      </div>
    );
  }

  return (
    <div className="dbd-field">
      <button
        type="button"
        className="dbd-chip"
        onClick={start}
        aria-expanded={open}
        title={empty ? '打开画布（会先给一张 new_table）' : `打开「${label}」`}
      >
        <span className="dbd-chip-icon" aria-hidden>▦</span>
        <span className="dbd-chip-text">
          <strong className="nowrap">{empty ? label : (doc.title || label)}</strong>
          <small className="nowrap">{empty ? '还没有设计' : dbDesignSummary(doc)}</small>
          <em>
            {DIALECT_LABELS[doc.dialect]}
            {problems.length ? ` · ${problems.length} 个问题` : ''}
            {ctx?.doc ? '' : ' · 点击打开画布'}
          </em>
        </span>
        <span className="dbd-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title || label}
          subtitle={`数据库设计 · ${DIALECT_LABELS[doc.dialect]}`}
          meta={(
            <>
              <span className="dbd-meta-count">{doc.tables.length} 表 / {columns} 列</span>
              {/* 任务 #139：画布就在这个 Peek 里，块头「⋯」被面板盖住——
                  「复制字段定位」必须在这里也能点到（拼的是 `dbdesign get` 那条读命令）。 */}
              <CopyFieldRefButton
                def={{ key: String(def.key), label: def.label, type: 'dbdesign', sensitive: def.sensitive === true } as any}
                entryId={promptCtx.entryId}
                entryTitle={promptCtx.entryTitle}
                value={doc}
              />
            </>
          )}
          mode={mode}
          onMode={setMode}
          onClose={() => { setOpen(false); setLinking(null); }}
          className="dbd-peek"
          persistKey="dbdesign"
          sideWeight={72}
          defaultMode="fullpage"
        >
          <div className="dbd-work">
            <div className="dbd-toolbar">
              <button type="button" className="btn small" onClick={() => { const res = addTable(doc); emit(res.doc); setSelection({ kind: 'table', tableId: res.table.id }); }}>＋ 新建表</button>
              <button type="button" className="btn small ghost" onClick={() => emit(layoutDesign(doc))} title="按外键方向自动排布（dagre），坐标写回值">自动布局</button>
              <button type="button" className="btn small ghost" onClick={() => emit(DEMO_RBAC)}>载入 RBAC 示例</button>
              <span className="dbd-toolbar-hint">拖动表头挪位置 · 从列的圆点拖出外键 · Ctrl/⌘ + 滚轮缩放</span>
            </div>
            <DbCanvas
              doc={doc}
              selection={selection}
              onSelect={setSelection}
              onChange={emit}
              linking={linking}
              onLink={(from, to) => { emit(linkColumns(doc, from, to)); setLinking(null); }}
              onCancelLink={() => setLinking(null)}
            />
            <DbInspector
              doc={doc}
              selection={selection}
              onChange={emit}
              onSelect={setSelection}
              onStartLink={(columnId) => setLinking({ columnId })}
              promptCtx={promptCtx}
            />
          </div>
          <div className="dbd-peek-foot">
            <span className="dbd-foot-info">
              {problems.length ? `问题 ${problems.length}：${problems.slice(0, 2).map((p) => p.message).join('；')}` : '设计无问题'}
            </span>
            <span className="dbd-foot-hint">拖动表头挪位置 · Ctrl/⌘ + 滚轮缩放 · 点空白平移</span>
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
