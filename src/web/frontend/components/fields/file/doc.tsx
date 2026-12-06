// file 的整页文档适配：list 布局。每个字段类型自带外壳，不共享间接层。
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function FileDoc(props: ControlProps) {
  return (
    <div className="doc-field doc-field-file" data-doc-layout="list">
      <FIELD_CONTROLS.file {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
