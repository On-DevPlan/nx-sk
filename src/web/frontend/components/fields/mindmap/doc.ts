// mindmap 的整页文档适配：peek 布局（主页入口卡 + 节点规模；画布在 Peek 里）。
// 与 dbdesign 的 doc 适配同构：每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function MindMapDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-mindmap', 'data-doc-layout': 'peek' },
    createElement(FIELD_CONTROLS.mindmap, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
