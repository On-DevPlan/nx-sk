import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// date 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "date",
  label: "日期",
  short: "日期：开始日、到期日、出生日期、入职日期等「某一天」。值是 `YYYY-MM-DD` 形式的字符串；顶层不校验格式（严格校验只在 table 的 date 列上），只记年月用 month，要时分秒用 text 存时间串。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
  order: 40,
};

registerFieldManifest(manifest);
