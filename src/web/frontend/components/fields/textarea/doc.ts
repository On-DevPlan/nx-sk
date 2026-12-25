// textarea 的整页文档适配：prose 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { TextareaControl } from './index.tsx';

export function TextareaDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-textarea', 'data-doc-layout': 'prose' },
    createElement(TextareaControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
