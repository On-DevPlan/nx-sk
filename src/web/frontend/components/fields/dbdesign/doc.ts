// dbdesign 的整页文档适配：peek 布局（主页摘要卡；画布在 Peek 里）。
// 与 shortcut 的 doc 适配同构：每个字段类型自带外壳，不共享间接层。
import { createElement } from 'react';
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function DbDesignDoc(props: ControlProps) {
  return createElement('div', { className: 'doc-field doc-field-dbdesign', 'data-doc-layout': 'peek' },
    createElement(FIELD_CONTROLS.dbdesign, { ...props, ctx: { ...(props.ctx || {}), doc: true } }));
}
