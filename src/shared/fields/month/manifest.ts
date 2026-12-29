import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// month 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "month",
  label: "月份",
  short: "月份：账单月、账期、入职月、统计月等「只到年月」的标量。值是 `YYYY-MM` 形式的字符串；具体某一天用 date，起止月份用两个 month 字段，多行月份与金额用 table 的 month 列。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
  order: 50,
};

registerFieldManifest(manifest);
