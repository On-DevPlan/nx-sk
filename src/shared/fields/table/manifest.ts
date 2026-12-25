import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// table 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "table",
  label: "表格（勾选/下拉/计算）",
  short: "表格：多行多列、每格有类型、可带公式列与表尾统计的结构化数据（`{columns, rows}`）。列结构住在值里（数字 / 日期 / 下拉 / 勾选 / 计算列均可，规则见 B01）；列固定、只是行数多的清单用 entrylist。",
  long: description,
  subcommands: [{"cli":"entry table","summary":"按字段读一张表（含计算列与合计）"}],
  scenario: null,
  getCommand: (c) => `nx-sk entry table ${c.entryId} --field ${c.key} --json`,
  detect: null,
};
