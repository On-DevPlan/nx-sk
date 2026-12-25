// svg-hub 的整页文档适配：panel 布局（主页入口卡；工作台在 Peek 子页里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { SvgHubControl } from './index.tsx';

export function SvgHubDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-svg-hub', 'data-doc-layout': 'panel' },
    createElement(SvgHubControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
