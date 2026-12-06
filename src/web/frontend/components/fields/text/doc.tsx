// text 的整页文档适配：paragraph 布局，复用同一份控件注册表。
import type { ControlProps } from '../types.ts';
import { DocAdapterShell } from '../../docField/shell.tsx';
import { FIELD_CONTROLS } from '../index.ts';

export function TextDoc(props: ControlProps) {
  return <DocAdapterShell {...props} control={FIELD_CONTROLS.text} className="doc-field-text" layout="paragraph" />;
}
