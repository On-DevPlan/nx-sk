// month 的整页文档适配：inline 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { MonthControl } from './index.tsx';

export function MonthDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-month', 'data-doc-layout': 'inline' },
    createElement(MonthControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
