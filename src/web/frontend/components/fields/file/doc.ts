// file 的整页文档适配：list 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FileControl } from './index.tsx';

export function FileDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-file', 'data-doc-layout': 'list' },
    createElement(FileControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
