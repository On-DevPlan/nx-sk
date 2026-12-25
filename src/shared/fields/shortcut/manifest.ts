import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// shortcut 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "shortcut",
  label: "快捷键（分组）",
  short: "快捷键：某个软件或场景的键位表，值按「组 → 条目 → 物理键位」三层组织（`combo` 存 KeyboardEvent.code，换布局不错位）。键位库在 Peek 子页可视化录入与查看；普通多值标签用 tags，不要拿它存键位。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
};
