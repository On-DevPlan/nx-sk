// select 的整页文档适配：inline 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function SelectDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-select', 'data-doc-layout': 'inline' },
    createElement(FIELD_CONTROLS.select, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
