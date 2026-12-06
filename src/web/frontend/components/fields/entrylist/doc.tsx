// entrylist 的整页文档适配：grid 布局。每个字段类型自带外壳，不共享间接层。
import type { ControlProps } from '../types.ts';
import { FIELD_CONTROLS } from '../index.ts';

export function EntryListDoc(props: ControlProps) {
  return (
    <div className="doc-field doc-field-entrylist" data-doc-layout="grid">
      <FIELD_CONTROLS.entrylist {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
