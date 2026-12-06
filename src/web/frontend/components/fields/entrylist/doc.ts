// entrylist 的整页文档适配：grid 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function EntryListDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-entrylist', 'data-doc-layout': 'grid' },
    createElement(FIELD_CONTROLS.entrylist, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
