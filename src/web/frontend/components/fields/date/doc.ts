// date 的整页文档适配：inline 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { DateControl } from './index.tsx';

export function DateDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-date', 'data-doc-layout': 'inline' },
    createElement(DateControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
