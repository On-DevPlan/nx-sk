import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// reference 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "reference",
  label: "资源引用（可检索）",
  short: "资源引用：指向条目 / 字段 / 附件（`nx-sk://…`）或外部 `http(s)://` / `file://` URL 的可点定位符数组。只引用位置、不持有文件（持有原件用 file）；面板把绑定值内联显示并支持悬浮实时预览，坏链会标灰。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 160,
  reference: "B07-资源引用",
};

registerFieldManifest(manifest);
