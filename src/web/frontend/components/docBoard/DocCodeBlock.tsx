// 文档视图的代码块（任务 #216）：主层只显示一个按钮（代码块内容可以多行，
// 不能塞进「一句一块、块内无换行」的正文里）；点开 Peek 才是等宽编辑面。
// 转块视图时它和相邻文档块一起合并成 fenced markdown。
import { useState } from 'react';
import { AutoTextarea } from '../ui/autoTextarea.tsx';
import { Peek, peekDefault } from '../peek/index.tsx';
import type { PeekMode } from '../peek/index.tsx';
import { peekHash, useFieldPeek } from '../peek/route.ts';
import type { ControlProps } from '../fields/types.ts';

export default function DocCodeBlock({ def, value, onChange, ctx }: ControlProps) {
  const text = String(value ?? '');
  // 深链同其他 Peek 字段：`?entry=<id>&peek=<字段 key>` 刷新可直接打开代码块编辑面。
  const [open, setOpen] = useFieldPeek(String(def?.key || ''), ctx);
  const [mode, setMode] = useState<PeekMode>(() => peekDefault('doc-code', 'fullpage'));
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const entryTitle = typeof ctx?.entryTitle === 'string' ? ctx.entryTitle : undefined;
  const label = def?.label && def.label !== def.key ? String(def.label) : '代码';
  const lines = text ? text.replace(/\r\n/g, '\n').split('\n').length : 0;
  const firstLine = text.split(/\r?\n/).find((s) => s.trim()) || '';
  return (
    <div className="doc-peek-field doc-code-chip-wrap">
      <button
        type="button"
        className="doc-peek-btn doc-peek-btn--code"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        title={firstLine ? `打开代码：${firstLine.slice(0, 80)}` : '打开代码编辑'}
      >
        <span className="doc-code-glyph" aria-hidden>{`{}`}</span>
        <span className="doc-peek-title">{label}</span>
        <span className="doc-peek-summary">{firstLine ? firstLine.trim().slice(0, 48) : '空'}</span>
        <span className="doc-peek-meta">{lines ? `${lines} 行` : '还没有内容'}</span>
        <span className="doc-peek-go" aria-hidden>{'→'}</span>
      </button>
      {open ? (
        <Peek
          ariaLabel={label}
          title={label}
          entryTitle={entryTitle}
          subtitle="代码块"
          fieldCopy={entryId ? { def, entryId, entryTitle, value: text } : undefined}
          mode={mode}
          onMode={setMode}
          onClose={() => setOpen(false)}
          className="doc-code-peek"
          persistKey="doc-code"
          defaultMode="fullpage"
          newTabHref={entryId ? peekHash(entryId, String(def?.key || '')) : undefined}
        >
          <div className="doc-code-peek-body">
            <AutoTextarea
              className="doc-code-input"
              value={text}
              onChange={(v: string) => onChange(v)}
              minRows={10}
              placeholder="在这里写代码…（Tab 缩进请用编辑器快捷键；内容可多行）"
              spellCheck={false}
            />
          </div>
        </Peek>
      ) : null}
    </div>
  );
}
