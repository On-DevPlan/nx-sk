// blender 字段：主页只露一张入口卡（模型项 / 风格数），工作台全在 Peek 子页里（默认整页）。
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
  try { return parseBinaryAsset(value, 'blender'); } catch { return parseBinaryAsset(null, 'blender'); }
}

export function BlenderControl({ def, value, onChange, ctx }: ControlProps) {
  const [open, setOpen] = useFieldPeek(String(def.key), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('blender', 'fullpage'));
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

  const label = def.label && def.label !== def.key ? def.label : 'Blender 建模';
  const hasContent = binaryAssetHasContent(doc);
  const summary = hasContent ? binaryAssetSummary(doc) : '空';
  const styles = doc.items.reduce((n, it) => n + it.styles.length, 0);
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;

  if (!hasContent && !open) {
    return (
      <div className="hub-empty">
        <span className="hub-empty-icon" aria-hidden>B</span>
        <span>还没有 Blender 模型。点开工作台载入 <code>.glb / .blend</code>，或由 agent 用 <code>nx-sk blender put --file @模型.glb</code> 写入。</span>
        <button type="button" className="btn small" onClick={() => setOpen(true)}>打开{label}</button>
      </div>
    );
  }

  return (
    <div className="hub-field-root">
      <button type="button" className="hub-chip" onClick={() => setOpen(true)} aria-expanded={open} title={`打开「${label}」`}>
        <span className="hub-chip-icon" aria-hidden>B</span>
        <span className="hub-chip-text">
          <strong>{doc.title?.trim() || label}</strong>
          <small>{summary}</small>
          <em>
            Blender 建模 · {doc.items.length} 个模型 · {styles} 套风格{ctx?.doc ? '' : ' · 点击打开 Peek'}
          </em>
        </span>
        <span className="hub-chip-go" aria-hidden>→</span>
      </button>

      {open ? (
        <Peek
          ariaLabel={label}
          title={doc.title?.trim() || label}
          subtitle={`Blender 建模 · ${summary}`}
          meta={<span className="hub-meta-count">{doc.items.length} 模型 / {styles} 风格</span>}
          fieldCopy={entryId
            ? { def: { key: String(def.key), label, type: 'blender' } as any, entryId, entryTitle, value: doc }
            : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="hub-peek"
          persistKey="blender"
          sideWeight={84}
          defaultMode="fullpage"
          newTabHref={entryId ? peekHash(entryId, String(def.key)) : undefined}
        >
          <BinaryAssetWorkbench kind="blender" doc={doc} onChange={patch} />
        </Peek>
      ) : null}
    </div>
  );
}
