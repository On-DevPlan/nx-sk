// table 的整页文档适配：grid 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { TableControl } from './index.tsx';

export function TableDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-table', 'data-doc-layout': 'grid' },
    createElement(TableControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
