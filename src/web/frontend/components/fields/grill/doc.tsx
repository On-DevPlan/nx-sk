// grill 的整页文档适配：panel 布局。每个字段类型自带外壳，不共享间接层。
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function GrillDoc(props: ControlProps) {
  return (
    <div className="doc-field doc-field-grill" data-doc-layout="panel">
      <FIELD_CONTROLS.grill {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
