import { AutoTextarea } from '../../ui/autoTextarea.tsx';
import type { ControlProps } from '../types.ts';

export function TextareaControl({ value, onChange }: ControlProps) {
  return <AutoTextarea value={value} onChange={onChange} />;
}

