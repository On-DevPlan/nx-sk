import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// textarea 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "textarea",
  label: "多行文本",
  short: "多行文本：长说明、备注、会议记录、命令片段等成段纯文本。值是一个字符串，换行原样保留但**不解析 Markdown**、不挂图片、待办不可勾选；要图文混排用 md，只要一行短值用 text。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
};
