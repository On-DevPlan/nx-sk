// shortcut 的整页文档适配：peek 布局。每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function ShortcutDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-shortcut', 'data-doc-layout': 'peek' },
    createElement(FIELD_CONTROLS.shortcut, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
