// file 的整页文档适配：list 布局，复用同一份控件注册表。
import type { ControlProps } from '../types.ts';
import { DocAdapterShell } from '../../docField/shell.tsx';
import { FIELD_CONTROLS } from '../index.ts';

export function FileDoc(props: ControlProps) {
  return <DocAdapterShell {...props} control={FIELD_CONTROLS.file} className="doc-field-file" layout="list" />;
}
