// grill 的整页文档适配：panel 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { GrillControl } from './index.tsx';

export function GrillDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-grill', 'data-doc-layout': 'panel' },
    createElement(GrillControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
