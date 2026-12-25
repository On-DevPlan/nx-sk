// quick 的整页文档适配：panel 布局（主页只露状态卡；工作台在 Peek 里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { QuickControl } from './index.tsx';

export function QuickDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-quick', 'data-doc-layout': 'panel' },
    createElement(QuickControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
