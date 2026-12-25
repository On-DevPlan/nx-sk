import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// month 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "month",
  label: "月份",
  short: "月份：账单月、账期、入职月、统计月等「只到年月」的标量。值是 `YYYY-MM` 形式的字符串；具体某一天用 date，起止月份用两个 month 字段，多行月份与金额用 table 的 month 列。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
};
