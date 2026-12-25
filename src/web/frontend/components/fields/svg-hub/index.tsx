// svg-hub 字段：主页只露一张入口卡（标题 + 演示/风格数），工作台全在 Peek 子页里（默认整页）。
//
// 工作台复用 HubWorkbench（与 html-hub 同一套画廊 ↔ 工作台布局），槽位是 svg / css / js。
import { useEffect, useRef, useState } from 'react';
import type { HubDoc } from '../../../../../shared/fields/types.ts';
import { parseSvgHub, svgHubHasContent, svgHubSummary } from '../../../../../shared/fields/svg-hub/index.ts';
import { hubCounts } from '../../../../../shared/hub.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { HubWorkbench } from '../../hub/HubWorkbench.tsx';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): HubDoc {
  try { return parseSvgHub(value); } catch { return parseSvgHub(null); }
}

export function SvgHubControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('svg-hub', 'fullpage'));
  const [doc, setDoc] = useState<HubDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const patch = (next: HubDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  };

  const label = def.label && def.label !== def.key ? def.label : 'SVG 演示库';
  const hasContent = svgHubHasContent(doc);
  const counts = hubCounts(doc);
  const summary = hasContent ? svgHubSummary(doc) : '空';
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  if (!hasContent && !open) {
    return (
      <div className="hub-empty">
        <span className="hub-empty-icon" aria-hidden>S</span>
        <span>还没有 SVG 演示。点开工作台新建，或由 agent 用 <code>nx-sk svg-hub add</code> 写入。</span>
        <button type="button" className="btn small" onClick={() => setOpen(true)}>打开{label}</button>
      </div>
    );
  }

  return (
    <div className="hub-field-root">
      <button type="button" className="hub-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="hub-chip-icon" aria-hidden>S</span>
        <span className="hub-chip-text">
          <strong>{doc.title?.trim() || label}</strong>
          <small>{summary}</small>
          <em>
            SVG 演示库 · {counts.demos} 个演示 · {counts.styles} 套风格{ctx?.doc ? '' : ' · 点击打开 Peek'}
          </em>
        </span>
        <span className="hub-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title?.trim() || label}
          subtitle={`SVG 演示库 · ${summary}`}
          meta={<span className="hub-meta-count">{counts.demos} 演示 / {counts.styles} 风格</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'svg-hub' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="hub-peek"
          persistKey="svg-hub"
          sideWeight={84}
          defaultMode="fullpage"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <HubWorkbench kind="svg-hub" doc={doc} onChange={patch} />
        </Peek>
      ) : null}
    </div>
  );
}
