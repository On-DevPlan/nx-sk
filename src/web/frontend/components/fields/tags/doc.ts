// tags 的整页文档适配：inline 布局，显示为 Notion 式灰色标签，点一下才进入编辑。
import { createElement as h, useEffect, useState } from 'react';
import type { ControlProps } from '../types.ts';

const SEP = /[,，、;；]+/;

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((x) => x.trim()).filter(Boolean);
  const text = String(value ?? '').trim();
  return text ? text.split(SEP).map((x) => x.trim()).filter(Boolean) : [];
}

export function TagsDoc(props: ControlProps) {
  const tags = parseTags(props.value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(tags.join('、'));

  useEffect(() => {
    if (!editing) setDraft(tags.join('、'));
  }, [editing, tags.join('\u0000')]);

  const commit = () => {
    props.onChange(parseTags(draft));
    setEditing(false);
  };

  if (editing) {
    return h(
      'div',
      { className: 'doc-field doc-field-tags', 'data-doc-layout': 'inline' },
      h('input', {
        className: 'doc-tags-input',
        autoFocus: true,
        value: draft,
        placeholder: props.def?.maxItems ? `「、」分隔，≤ ${props.def.maxItems}` : '输入标签，用「、」分隔',
        disabled: props.disabled,
        'aria-label': props.def?.label || '标签',
        onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
        onBlur: commit,
        onKeyDown: (e: { key: string; preventDefault: () => void }) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          if (e.key === 'Escape') { setEditing(false); setDraft(tags.join('、')); }
        },
      }),
    );
  }

  return h(
    'div',
    { className: 'doc-field doc-field-tags', 'data-doc-layout': 'inline' },
    h(
      'div',
      {
        className: 'doc-tags',
        role: props.disabled ? undefined : 'button',
        tabIndex: props.disabled ? -1 : 0,
        title: props.disabled ? undefined : '点击编辑标签',
        onClick: props.disabled ? undefined : () => setEditing(true),
        onKeyDown: props.disabled
          ? undefined
          : (e: { key: string; preventDefault: () => void }) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(true); }
            },
      },
      tags.length
        ? tags.map((tag, index) => h('span', { className: 'doc-tag', key: `${tag}-${index}` }, tag))
        : h('span', { className: 'doc-empty-value' }, 'Empty'),
      props.disabled
        ? null
        : h(
            'button',
            {
              type: 'button',
              className: 'doc-tag-add',
              title: '添加标签',
              'aria-label': '添加标签',
              onClick: (e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                setEditing(true);
              },
            },
            '+',
          ),
    ),
  );
}