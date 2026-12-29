import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { isPlainRow } from '../detect.ts';

// entrylist 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "entrylist",
  label: "结构清单（变长行）",
  short: "结构清单：列固定、行数不定的行对象数组（多组账号 / 链接 / 机器清单）。列声明在字段定义的 `fields` 里、标签即列名，敏感列密文落盘；每行列不同或要公式/合计用 table，简单的几个值用 tags。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw) && raw.length > 0 && raw.every(isPlainRow),
  detectRank: 32,
  order: 90,
  reference: "B02-结构清单",
};

registerFieldManifest(manifest);
