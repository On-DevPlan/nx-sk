// textarea 的整页文档适配：prose 布局，复用同一份控件注册表。
import type { ControlProps } from '../types.ts';
import { DocAdapterShell } from '../../docField/shell.tsx';
import { FIELD_CONTROLS } from '../index.ts';

export function TextareaDoc(props: ControlProps) {
  return <DocAdapterShell {...props} control={FIELD_CONTROLS.textarea} className="doc-field-textarea" layout="prose" />;
}
