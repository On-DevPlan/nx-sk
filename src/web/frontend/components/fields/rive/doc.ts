// rive 的整页文档适配：panel 布局（主页入口卡；工作台在 Peek 子页里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { RiveControl } from './index.tsx';

export function RiveDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-rive', 'data-doc-layout': 'panel' },
    createElement(RiveControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
