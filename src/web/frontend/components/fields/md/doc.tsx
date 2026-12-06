// md 的整页文档适配：prose 布局，复用同一份控件注册表。
import type { ControlProps } from '../types.ts';
import { DocAdapterShell } from '../../docField/shell.tsx';
import { FIELD_CONTROLS } from '../index.ts';

export function MdDoc(props: ControlProps) {
  return <DocAdapterShell {...props} control={FIELD_CONTROLS.md} className="doc-field-md" layout="prose" />;
}
