// rive 字段：主页只露一张入口卡（动画项 / 风格数），工作台全在 Peek 子页里（默认整页）。
import { useEffect, useRef, useState } from 'react';
import type { BinaryAssetDoc } from '../../../../../shared/binary-asset.ts';
import { binaryAssetHasContent, binaryAssetSummary, parseBinaryAsset } from '../../../../../shared/binary-asset.ts';
import { peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { Peek } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import { BinaryAssetWorkbench } from '../../binary-asset/BinaryAssetWorkbench.tsx';
import type { ControlProps } from '../types.ts';

function safeDoc(value: unknown): BinaryAssetDoc {
  try { return parseBinaryAsset(value, 'rive'); } catch { return parseBinaryAsset(null, 'rive'); }
}

export function RiveControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('rive', 'fullpage'));
  const [doc, setDoc] = useState<BinaryAssetDoc>(() => safeDoc(value));
  const lastValue = useRef<unknown>(value);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    setDoc(safeDoc(value));
  }, [value]);

  const patch = (next: BinaryAssetDoc) => {
    lastValue.current = next;
    setDoc(next);
    onChange(next);
  };

  const label = def.label && def.label !== def.key ? def.label : 'Rive 动画';
  const hasContent = binaryAssetHasContent(doc);
  const summary = hasContent ? binaryAssetSummary(doc) : '空';
  const styles = doc.items.reduce((n, it) => n + it.styles.length, 0);
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  if (!hasContent && !open) {
    return (
      <div className="hub-empty">
        <span className="hub-empty-icon" aria-hidden>R</span>
        <span>还没有 Rive 动画。点开工作台载入 <code>.riv</code>，或由 agent 用 <code>nx-sk rive put --file @动画.riv</code> 写入。</span>
        <button type="button" className="btn small" onClick={() => setOpen(true)}>打开{label}</button>
      </div>
    );
  }

  return (
    <div className="hub-field-root">
      <button type="button" className="hub-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="hub-chip-icon" aria-hidden>R</span>
        <span className="hub-chip-text">
          <strong>{doc.title?.trim() || label}</strong>
          <small>{summary}</small>
          <em>
            Rive 动画 · {doc.items.length} 个动画 · {styles} 套风格{ctx?.doc ? '' : ' · 点击打开 Peek'}
          </em>
        </span>
        <span className="hub-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title?.trim() || label}
          subtitle={`Rive 动画 · ${summary}`}
          meta={<span className="hub-meta-count">{doc.items.length} 动画 / {styles} 风格</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'rive' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="hub-peek"
          persistKey="rive"
          sideWeight={84}
          defaultMode="fullpage"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <BinaryAssetWorkbench kind="rive" doc={doc} onChange={patch} />
        </Peek>
      ) : null}
    </div>
  );
}
