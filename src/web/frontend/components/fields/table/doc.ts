// table 的整页文档适配：grid 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function TableDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-table', 'data-doc-layout': 'grid' },
    createElement(FIELD_CONTROLS.table, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
