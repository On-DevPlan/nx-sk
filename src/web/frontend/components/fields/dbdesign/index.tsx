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
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import type { ControlProps } from '../types.ts';
import { DbCanvas, type Selection } from './canvas.tsx';
import { DEMO_RBAC } from './demo.ts';
import { DbInspector } from './inspector/index.tsx';
import { IconAct } from './inspector/shared.tsx';
import { addTable, linkColumns, seedDoc } from './ops.ts';

function safeDoc(value: unknown): DbDesignDoc {
  try { return parseDbDesign(value); } catch { return parseDbDesign(null); }
}

export function DbDesignControl({ def, value, onChange, ctx }: ControlProps) {
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('dbdesign', 'fullpage'));
  const [doc, setDoc] = useState<DbDesignDoc>(() => safeDoc(value));
  const [selection, setSelection] = useState<Selection>(null);
  const [linking, setLinking] = useState<{ columnId: string } | null>(null);
  /** 任务 #144：检查器的第二层视图（设置）。Esc 先回主视图，再关 Peek。 */
  const [view, setView] = useState<'main' | 'settings'>('main');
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

  // 通过深链直接打开一个还没有内容的 dbdesign Peek 子页：先给一张空白表，画布才立得起来。
  useEffect(() => {
    if (!open || !empty) return;
    const next = seedDoc(doc.dialect);
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  }, [open, empty, doc.dialect, onChange]);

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

  if (empty && !open) {
    return (
      <div className="dbd-empty">
        <span className="dbd-empty-icon" aria-hidden>▦</span>
        <span>还没有数据库设计</span>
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
        // 任务 #139 / #141：画布就在这个 Peek 里，块头「⋯」被面板盖住——
        // 边框（头部）统一画「定位复制 / 业务场景复制」两颗按钮（拼的是 `dbdesign get` 那条读命令）。
        <Peek
          ariaLabel={label}
          title={doc.title || label}
          subtitle={`数据库设计 · ${DIALECT_LABELS[doc.dialect]}`}
          meta={<span className="dbd-meta-count">{doc.tables.length} 表 / {columns} 列</span>}
          fieldCopy={{
            def: { key: String(def.key), label: def.label, type: 'dbdesign', sensitive: def.sensitive === true } as any,
            entryId: promptCtx.entryId,
            entryTitle: promptCtx.entryTitle,
            value: doc,
          }}
          mode={mode}
          onMode={setMode}
          onClose={() => {
            if (view === 'settings') { setView('main'); return; }
            setOpen(false);
            setLinking(null);
          }}
          className="dbd-peek"
          persistKey="dbdesign"
          sideWeight={72}
          defaultMode="fullpage"
          newTabHref={promptCtx.entryId ? peekHash(promptCtx.entryId, String(def.key)) : undefined}
        >
          <div className="dbd-work">
            {/* 操作入口列表：统一走 SVG 图标按钮，悬浮给说明 + 主题色浅阴影，点击执行（任务 #147）。 */}
            <div className="dbd-toolbar" role="toolbar" aria-label="画布操作">
              <IconAct name="plus" label="新建表" hint="新建表（追加一张空表）" onClick={() => { const res = addTable(doc); emit(res.doc); setSelection({ kind: 'table', tableId: res.table.id }); }} />
              <IconAct name="layout" label="自动布局" hint="自动布局：按外键方向自动排布（dagre），坐标写回值" onClick={() => emit(layoutDesign(doc))} />
              <IconAct name="book" label="载入 RBAC 示例" hint="载入 RBAC 示例（替换当前画布）" onClick={() => emit(DEMO_RBAC)} />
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
              view={view}
              onView={setView}
            />
          </div>
          <div className="dbd-peek-foot">
            <span className="dbd-foot-info">
              {problems.length ? `问题 ${problems.length}：${problems.slice(0, 2).map((p) => p.message).join('；')}` : '设计无问题'}
            </span>
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
