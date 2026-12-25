// html-hub 的整页文档适配：panel 布局（主页入口卡；工作台在 Peek 子页里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function HtmlHubDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-html-hub', 'data-doc-layout': 'panel' },
    createElement(FIELD_CONTROLS['html-hub'], { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
