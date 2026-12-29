import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';
import { looksLikeSourceList } from './detect.ts';

// source 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "source",
  label: "原始资料（乱入后整理）",
  short: "原始资料袋：每个条目自带、先乱入后整理的暂存区。值是一条资料一项的数组（文字 / 文件 / 网址 + 整理留痕 mapped），不计完整度、不占分组；整理后应转成 md / file / reference 等正式字段，命令任务用它承载。",

  subcommands: [{"cli":"source get","summary":"读原始资料袋（条目 / 状态 / 附件位置）"},{"cli":"source add","summary":"往资料袋里追加一条（文字 / 文件 / 网址）"}],
  scenario: scenario,
  getCommand: (c) => `nx-sk source get ${c.entryId} --json`,
  detect: (raw) => Array.isArray(raw) && looksLikeSourceList(raw),
  detectRank: 31,
  order: 110,
  reference: "B05-原始资料",
};

registerFieldManifest(manifest);
