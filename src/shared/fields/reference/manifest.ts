import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// reference 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "reference",
  label: "资源引用（可检索）",
  short: "资源引用：指向条目 / 字段 / 附件（`nx-sk://…`）或外部 `http(s)://` / `file://` URL 的可点定位符数组。只引用位置、不持有文件（持有原件用 file）；面板把绑定值内联显示并支持悬浮实时预览，坏链会标灰。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
};
