// textarea 的整页文档适配：prose 布局。每个字段类型自带外壳，不共享间接层。
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function TextareaDoc(props: ControlProps) {
  return (
    <div className="doc-field doc-field-textarea" data-doc-layout="prose">
      <FIELD_CONTROLS.textarea {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
