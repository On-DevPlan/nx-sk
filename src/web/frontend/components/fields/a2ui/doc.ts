// a2ui 的整页文档适配：panel 布局（主页摘要卡；正文在 Peek 里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { A2uiControl } from './index.tsx';

export function A2uiDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-a2ui', 'data-doc-layout': 'panel' },
    createElement(A2uiControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}