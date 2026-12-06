// debug 的整页文档适配：panel 布局。每个字段类型自带外壳，不共享间接层。
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function DebugDoc(props: ControlProps) {
  return (
    <div className="doc-field doc-field-debug" data-doc-layout="panel">
      <FIELD_CONTROLS.debug {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
