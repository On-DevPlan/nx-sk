import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// md 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "md",
  label: "图文（可贴图）",
  short: "图文：带标题、粗体、待办、图片与 GFM 表格的 Markdown 正文。值是一段 markdown 字符串，本地图片只认 `![说明](f_xxx)` 附件 id，待办 `- [ ]` 在面板里可直接勾选写回正文；只要多行纯文本用 textarea。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
};
