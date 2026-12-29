import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// tags 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "tags",
  label: "多值标签",
  short: "多值标签：客户、部署、论文等可横切的分类集合。值是字符串数组，CLI 用 `、` / `,` / `;` / 空白分隔，逐项 trim、去空、不去重，`maxItems` 可限上限；单值枚举用 select，条目自己的一句说明用条目 desc 属性。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw),
  detectRank: 33,
  order: 80,
};

registerFieldManifest(manifest);
