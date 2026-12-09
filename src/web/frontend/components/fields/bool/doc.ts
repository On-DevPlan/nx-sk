// bool 的整页文档适配：inline 布局。属性名在左侧，右侧只留一个 Notion 式复选框。
import { createElement as h } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import type { ControlProps } from '../types.ts';

export function BoolDoc(props: ControlProps) {
  const checked = props.value === true || props.value === 'true' || props.value === '是';
  return h(
    'div',
    { className: 'doc-field doc-field-bool', 'data-doc-layout': 'inline' },
    h(
      'label',
      { className: `doc-bool${checked ? ' is-checked' : ''}`, title: checked ? '已勾选' : '未勾选' },
      h('input', {
        type: 'checkbox',
        checked,
        disabled: props.disabled,
        'aria-label': props.def?.label || '勾选',
        onChange: (e: { target: { checked: boolean } }) => props.onChange(e.target.checked),
      }),
      h('span', { className: 'doc-bool-box', 'aria-hidden': true }, checked ? h(Icon, { name: 'check', size: 'sm' }) : null),
    ),
  );
}