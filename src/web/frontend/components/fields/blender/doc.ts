// blender 的整页文档适配：panel 布局（主页入口卡；工作台在 Peek 子页里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { BlenderControl } from './index.tsx';

export function BlenderDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-blender', 'data-doc-layout': 'panel' },
    createElement(BlenderControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
