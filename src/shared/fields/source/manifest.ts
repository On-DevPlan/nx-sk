import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { scenario } from './scenario.ts';
import { looksLikeSourceList } from './detect.ts';

// source 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "source",
  label: "原始资料（乱入后整理）",
  short: "原始资料袋：每个条目自带、先乱入后整理的暂存区。值是一条资料一项的数组（文字 / 文件 / 网址 + 整理留痕 mapped），不计完整度、不占分组；整理后应转成 md / file / reference 等正式字段，命令任务用它承载。",
  long: description,
  subcommands: [{"cli":"source get","summary":"读原始资料袋（条目 / 状态 / 附件位置）"},{"cli":"source add","summary":"往资料袋里追加一条（文字 / 文件 / 网址）"}],
  scenario: scenario,
  getCommand: (c) => `nx-sk source get ${c.entryId} --json`,
  detect: (raw) => Array.isArray(raw) && looksLikeSourceList(raw),
  detectRank: 31,
};
