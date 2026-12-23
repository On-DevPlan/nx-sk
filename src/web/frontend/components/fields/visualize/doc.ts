// visualize 的整页文档适配：panel 布局（主页摘要卡；卡片在 Peek 的沙箱里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function VisualizeDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-visualize', 'data-doc-layout': 'panel' },
    createElement(FIELD_CONTROLS.visualize, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
