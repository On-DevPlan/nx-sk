// text 的整页文档适配：paragraph 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { TextControl } from './index.tsx';

export function TextDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-text', 'data-doc-layout': 'paragraph' },
    createElement(TextControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
