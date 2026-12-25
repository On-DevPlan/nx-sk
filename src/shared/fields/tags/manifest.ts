import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// tags 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "tags",
  label: "多值标签",
  short: "多值标签：客户、部署、论文等可横切的分类集合。值是字符串数组，CLI 用 `、` / `,` / `;` / 空白分隔，逐项 trim、去空、不去重，`maxItems` 可限上限；单值枚举用 select，条目自己的一句说明用条目 desc 属性。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw),
  detectRank: 33,
};
