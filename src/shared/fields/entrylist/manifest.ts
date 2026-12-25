import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { isPlainRow } from '../detect.ts';

// entrylist 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "entrylist",
  label: "结构清单（变长行）",
  short: "结构清单：列固定、行数不定的行对象数组（多组账号 / 链接 / 机器清单）。列声明在字段定义的 `fields` 里、标签即列名，敏感列密文落盘；每行列不同或要公式/合计用 table，简单的几个值用 tags。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw) && raw.length > 0 && raw.every(isPlainRow),
  detectRank: 32,
};
