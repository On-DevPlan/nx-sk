import { useState } from 'react';
import { AutoTextarea } from '../../ui/autoTextarea.tsx';
import { Peek, peekDefault } from '../../peek/index.tsx';
import type { PeekMode } from '../../peek/index.tsx';
import { peekHash, useFieldPeek } from '../../peek/route.ts';
import type { ControlProps } from '../types.ts';

/**
 * 多行文本。卡片模式直接是自适应高度 textarea；文档模式（ctx.doc）里收成
 * 「一个按钮 → Peek 里编辑」（任务 #216：多行内容不进文档正文，块内才能保证没有换行符）。
 */
export function TextareaControl(props: ControlProps) {
  const { def, value, onChange, ctx } = props;
  const doc = ctx?.doc === true;
  const [open, setOpen] = useFieldPeek(String(def?.key || ''), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('textarea', 'center'));
  if (!doc) return <AutoTextarea value={value} onChange={onChange} />;
  const text = String(value ?? '');
  const firstLine = text.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  const label = def?.label && def.label !== def.key ? String(def.label) : '多行文本';
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;
  const summary = firstLine ? `${firstLine.slice(0, 48)}${firstLine.length > 48 ? '…' : ''}` : '空';
  return (
    <div className="doc-peek-field doc-textarea-chip-wrap">
      <button
        type="button"
        className="doc-peek-btn"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        title={`打开「${label}」：${firstLine || '还没有内容'}`}
      >
        <span className="doc-peek-title">{label}</span>
        <span className="doc-peek-summary">{summary}</span>
        <span className="doc-peek-meta">{text.trim() ? `${text.split(/\r?\n/).length} 行` : '还没有内容'}</span>
        <span className="doc-peek-go" aria-hidden>{'→'}</span>
      </button>
      {open ? (
        <Peek
          ariaLabel={label}
          title={label}
          entryTitle={entryTitle}
          subtitle="多行文本"
          fieldCopy={entryId ? { def, entryId, entryTitle, value } : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="doc-textarea-peek"
          persistKey="textarea"
          defaultMode="center"
          newTabHref={entryId ? peekHash(entryId, String(def?.key || '')) : undefined}
        >
          <div className="doc-textarea-peek-body">
            <AutoTextarea value={value} onChange={onChange} minRows={6} />
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
