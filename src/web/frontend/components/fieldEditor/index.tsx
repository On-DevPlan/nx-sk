// 字段编辑器：按字段字典的 type 决定控件。
// 字典来自后端（template.fields），所以**面板能填的字段与 CLI 能填的字段天然一致**。
//
// 控件的分派收在 `./fields/index.ts` 的 `FIELD_CONTROLS: Record<FieldType, Control>`：
// 每种类型一个 `.tsx`，漏实现由 `tsc -b` 拦住；运行时对历史脏类型兜底到单行文本。
import { controlOf } from '../fields/index.ts';
import { DEFAULT_FIELD_TYPE } from '../../../../shared/fields/types.ts';
import type { ControlProps } from '../fields/types.ts';

export function FieldControl({ def, value, onChange, disabled, ctx }: ControlProps) {
  const type = def.type || DEFAULT_FIELD_TYPE;
  const v = value === null || value === undefined ? '' : value;
  const Control = controlOf(type);
  return <Control def={def} value={v} onChange={onChange} disabled={disabled} ctx={ctx} />;
}
