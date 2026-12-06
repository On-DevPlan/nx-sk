import type { ReactNode } from 'react';
import type { Control, ControlProps } from '../fields/types.ts';

/** 文档字段适配的统一外壳：只负责 doc class / layout / ctx.doc，不写类型分支。 */
export function DocAdapterShell({ control: Control, className, layout, ...props }: ControlProps & {
  control: Control; className: string; layout: string;
}): ReactNode {
  return (
    <div className={`doc-field ${className}`} data-doc-layout={layout}>
      <Control {...props} ctx={{ ...(props.ctx || {}), doc: true }} />
    </div>
  );
}
