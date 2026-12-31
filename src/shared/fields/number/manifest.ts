import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// number 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "number",
  label: "数字",
  short: "数字：工时、数量、金额、评分等需要合计 / 排序 / 比较的标量。值按 number 读写，非数字输入（如「两小时」）当场报错拒绝；单位写进字段名（表列 unit 仅兼容旧数据 / CLI），不要混进值里；要公式列与表尾统计用 table。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: null,
  order: 30,
};

registerFieldManifest(manifest);
