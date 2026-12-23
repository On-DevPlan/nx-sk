// mindmap 字段：主页只露一张入口卡（标题 + 节点规模），画布全在 Peek 里（默认整页）。
//
// 与 dbdesign / quick 同一条产品纪律：条目页是一眼扫过的台账，导图属于「一条独立内容」；
// 卡片报「N 个节点 · M 层」，点开进入 Mind Elixir 画布。画布里的改动经 onChange 写回
// 同一份草稿保存链（与其它字段一致，不另开一套保存逻辑）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  mindMapHasContent, mindMapNodeCount, mindMapSummary, mindMapTitle, parseMindMap,
  seedMindMap,
} from '../../../../../shared/fields/mindmap/index.ts';
import type { MindMapDoc } from '../../../../../shared/fields/types.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import type { ControlProps } from '../types.ts';
import { MindMapCanvas } from './canvas.tsx';

function safeDoc(value: unknown): MindMapDoc {
  try { return parseMindMap(value); } catch { return parseMindMap(null); }
}

export function MindMapFieldControl({ def, value, onChange, ctx }: ControlProps) {
  // Peek 子页开关走地址栏路由（`?entry=<id>&peek=<字段 key>`）：刷新后直达同一字段的 Peek 子页。
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('mindmap', 'fullpage'));
  const [doc, setDoc] = useState<MindMapDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const emit = useCallback((next: MindMapDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  }, [onChange]);

  const label = def.label && def.label !== def.key ? def.label : '思维导图';
  const empty = !mindMapHasContent(doc);
  const title = mindMapTitle(doc, label);
  const summary = empty ? '还没有内容' : mindMapSummary(doc);
  const nodeCount = mindMapNodeCount(doc);

  // 打开空导图（含深链直达）：先给一个中心主题节点，画布才立得起来。
  useEffect(() => {
    if (open && !wasOpen.current) {
      const current = safeDoc(lastValue.current);
      if (!mindMapHasContent(current)) emit(seedMindMap(label));
    }
    wasOpen.current = open;
  }, [open, label, emit]);

  const promptCtx = useMemo(() => ({
    entryId: typeof ctx?.entryId === 'string' ? ctx.entryId : '',
    entryTitle: typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : '',
    fieldKey: String(def.key ?? ''),
    fieldLabel: String(def.label ?? ''),
  }), [ctx?.entryId, ctx?.entryTitle, def.key, def.label]);

  return (
    <div className="mmp-field">
      <button
        type="button"
        className="mmp-chip"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        title={empty ? '打开思维导图（会先给一个中心主题）' : `打开「${title}」`}
      >
        <span className="mmp-chip-icon" aria-hidden>M</span>
        <span className="mmp-chip-text">
          <strong className="nowrap">{empty ? label : title}</strong>
          <small className="nowrap">{summary}</small>
        </span>
        <span className="mmp-chip-count">{empty ? '空' : `${nodeCount} 节点`}</span>
        <span className="mmp-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={title}
          subtitle={`思维导图 · ${empty ? '空' : mindMapSummary(doc)}`}
          meta={<span className="mmp-meta-count">{empty ? '空' : mindMapSummary(doc)}</span>}
          fieldCopy={{
            def: { key: String(def.key), label: def.label, type: 'mindmap', sensitive: def.sensitive === true } as any,
            entryId: promptCtx.entryId,
            entryTitle: promptCtx.entryTitle,
            value: doc,
          }}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="mmp-peek"
          persistKey="mindmap"
          sideWeight={72}
          defaultMode="fullpage"
          newTabHref={promptCtx.entryId ? peekHash(promptCtx.entryId, String(def.key)) : undefined}
        >
          <MindMapCanvas doc={doc} onDoc={emit} />
        </Peek>
      ) : null}
    </div>
  );
}
