// secret 的整页文档适配：inline 布局，默认打码，眼睛按钮按需显形。
//
// 文档模式不是表单：把密文原文一直摊在页面上既难读也不安全。这里保留就地编辑，
// 但默认只显示掩码；点击眼睛才在本次会话里显形，刷新后回到隐藏。
import { createElement as h, useState } from 'react';
import { Icon } from '../../../asset/icon/index.tsx';
import type { ControlProps } from '../types.ts';

export function SecretDoc(props: ControlProps) {
  const [revealed, setRevealed] = useState(false);
  const value = String(props.value ?? '');
  return h(
    'div',
    { className: 'doc-field doc-field-secret', 'data-doc-layout': 'inline' },
    h(
      'div',
      { className: `doc-secret${revealed ? ' is-revealed' : ''}` },
      h('input', {
        key: 'input',
        type: revealed ? 'text' : 'password',
        value,
        placeholder: value ? '' : '未设置',
        autoComplete: 'off',
        spellCheck: false,
        disabled: props.disabled,
        'aria-label': props.def?.label || '密文',
        onChange: (e: { target: { value: string } }) => props.onChange(e.target.value),
      }),
      h(
        'button',
        {
          key: 'eye',
          type: 'button',
          className: `doc-secret-eye${revealed ? ' is-on' : ''}`,
          title: revealed ? '隐藏密文' : '显示密文',
          'aria-label': revealed ? '隐藏密文' : '显示密文',
          'aria-pressed': revealed,
          disabled: !value,
          onClick: () => setRevealed((v) => !v),
        },
        h(Icon, { name: 'eye', size: 'sm' }),
      ),
    ),
  );
}