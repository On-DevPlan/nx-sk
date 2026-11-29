// ext 字段（type='ext'）的控件：**只读的一行说明**。
//
// ext 是系统字段（这一条条目自己的版式与字段排序）——面板的正文板已经把它用掉了，
// 这里只是兜底：万一它出现在字段列表里（老数据 / 导入包），也别假装能编辑。
// 写成输入框等于让人以为填了能存下来——与组字段（GroupControl）同一条纪律。
import type { ControlProps } from '../types.ts';

export function ExtControl({ def }: ControlProps) {
  const title = String(def?.label || def?.key || '');
  return (
    <div className="fld-group-title" data-key={String(def?.key || '')}>
      <span className="fld-group-title-text">{title}</span>
      <span className="fld-group-title-count">系统字段 · 由正文版式自动维护</span>
    </div>
  );
}
