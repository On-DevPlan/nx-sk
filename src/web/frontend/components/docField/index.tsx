// 文档模式的字段渲染入口：字段类型 → 控件 + doc 适配（registry.ts）。
//
// 它与卡片模式的 FieldControl 是**同一份控件契约**（def/value/onChange/ctx），
// 区别只在：ctx.doc = true，外层套 doc 布局类；控件内部不再有卡片边框。
import type { ReactNode } from 'react';
import { controlOf } from '../fields/index.ts';
import type { ControlProps } from '../fields/types.ts';
import type { FieldType } from '../../../../shared/fields/types.ts';
import { DOC_ADAPTERS } from './registry.ts';

/**
 * 文档模式下的字段控件。
 *
 * 所有字段类型都走这里：`DOC_ADAPTERS` 决定外层 class 与布局语义（paragraph /
 * prose / inline / grid / list / peek / panel），控件本身仍复用注册表，避免第二套实现。
 */
export function DocFieldControl(props: ControlProps): ReactNode {
  const type = String(props.def?.type || 'text') as FieldType;
  const adapter = DOC_ADAPTERS[type] || DOC_ADAPTERS.text;
  const Control = controlOf(type);
  return (
    <div className={`doc-field ${adapter.className}`} data-doc-layout={adapter.layout}>
      <Control {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}