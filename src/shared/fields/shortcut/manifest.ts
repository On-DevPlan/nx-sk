import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// shortcut 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "shortcut",
  label: "快捷键（分组）",
  short: "快捷键：某个软件或场景的键位表，值按「组 → 条目 → 物理键位」三层组织（`combo` 存 KeyboardEvent.code，换布局不错位）。键位库在 Peek 子页可视化录入与查看；普通多值标签用 tags，不要拿它存键位。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 150,
  reference: "B09-快捷键",
};

registerFieldManifest(manifest);
