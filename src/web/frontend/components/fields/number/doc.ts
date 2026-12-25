// number 的整页文档适配：inline 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { NumberControl } from './index.tsx';

export function NumberDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-number', 'data-doc-layout': 'inline' },
    createElement(NumberControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
