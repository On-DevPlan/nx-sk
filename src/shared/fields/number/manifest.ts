import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// number 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "number",
  label: "数字",
  short: "数字：工时、数量、金额、评分等需要合计 / 排序 / 比较的标量。值按 number 读写，非数字输入（如「两小时」）当场报错拒绝；单位写进字段名或表列 unit，不要混进值里；要公式列与表尾统计用 table。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
};
