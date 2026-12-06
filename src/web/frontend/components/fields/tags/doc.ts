// tags 的整页文档适配：inline 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function TagsDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-tags', 'data-doc-layout': 'inline' },
    createElement(FIELD_CONTROLS.tags, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
