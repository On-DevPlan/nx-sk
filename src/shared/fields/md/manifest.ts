import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// md 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "md",
  label: "图文（可贴图）",
  short: "图文：带标题、粗体、待办、图片与 GFM 表格的 Markdown 正文。值是一段 markdown 字符串，本地图片只认 `![说明](f_xxx)` 附件 id，待办 `- [ ]` 在面板里可直接勾选写回正文；只要多行纯文本用 textarea。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 140,
  reference: "B03-图文",
};

registerFieldManifest(manifest);
