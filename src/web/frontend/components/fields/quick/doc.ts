// quick 的整页文档适配：panel 布局（主页只露状态卡；工作台在 Peek 里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function QuickDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-quick', 'data-doc-layout': 'panel' },
    createElement(FIELD_CONTROLS.quick, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
