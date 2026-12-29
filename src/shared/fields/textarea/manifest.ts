import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// textarea 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "textarea",
  label: "多行文本",
  short: "多行文本：长说明、备注、会议记录、命令片段等成段纯文本。值是一个字符串，换行原样保留但**不解析 Markdown**、不挂图片、待办不可勾选；要图文混排用 md，只要一行短值用 text。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
  order: 20,
};

registerFieldManifest(manifest);
