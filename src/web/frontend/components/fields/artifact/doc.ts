// artifact 的整页文档适配：panel 布局（主页摘要卡；正文在 Peek 里）。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { ArtifactControl } from './index.tsx';

export function ArtifactDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-artifact', 'data-doc-layout': 'panel' },
    createElement(ArtifactControl, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
