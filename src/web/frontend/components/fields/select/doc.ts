// select 的整页文档适配：inline 布局，显示为 Notion 式胶囊 + 原生下拉浮层。
import { createElement as h } from 'react';
import type { ControlProps } from '../types.ts';

export function SelectDoc(props: ControlProps) {
  const options = props.def?.options || [];
  const raw = props.value === null || props.value === undefined ? '' : String(props.value);
  const value = raw;
  const custom = value !== '' && !options.includes(value);
  return h(
    'div',
    { className: 'doc-field doc-field-select', 'data-doc-layout': 'inline' },
    h(
      'div',
      { className: `doc-select${value ? '' : ' is-empty'}` },
      h('span', { className: 'doc-select-pill' }, value || 'Empty'),
      h('span', { className: 'doc-select-caret', 'aria-hidden': true }, '▾'),
      h(
        'select',
        {
          className: 'doc-select-native',
          value,
          disabled: props.disabled,
          'aria-label': props.def?.label || '单选',
          onChange: (e: { target: { value: string } }) => props.onChange(e.target.value),
        },
        [
          h('option', { value: '', key: '__empty' }, 'Empty'),
          ...options.map((option: string) => h('option', { value: option, key: option }, option)),
          custom ? h('option', { value, key: '__custom' }, `${value}（当前值）`) : null,
        ],
      ),
    ),
  );
}