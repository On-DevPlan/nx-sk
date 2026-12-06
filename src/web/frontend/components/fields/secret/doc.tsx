// secret 的整页文档适配：inline 布局，复用同一份控件注册表。
import type { ControlProps } from '../types.ts';
import { DocAdapterShell } from '../../docField/shell.tsx';
import { FIELD_CONTROLS } from '../index.ts';

export function SecretDoc(props: ControlProps) {
  return <DocAdapterShell {...props} control={FIELD_CONTROLS.secret} className="doc-field-secret" layout="inline" />;
}
