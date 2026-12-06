// file 的整页文档适配：list 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function FileDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-file', 'data-doc-layout': 'list' },
    createElement(FIELD_CONTROLS.file, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
