// reference 的整页文档适配：panel 布局。每个字段类型自带外壳，不共享间接层。
// 旧类型名 debug 的文档也经 docComponentFor 的 canonicalFieldType 收口到这里（#124）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { ReferenceControl } from './index.tsx';

export function ReferenceDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-debug', 'data-doc-layout': 'panel' },
    createElement(ReferenceControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
