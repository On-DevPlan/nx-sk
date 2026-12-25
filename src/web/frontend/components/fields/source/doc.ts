// source 的整页文档适配：peek 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { SourceControl } from './index.tsx';

export function SourceDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-source', 'data-doc-layout': 'peek' },
    createElement(SourceControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
