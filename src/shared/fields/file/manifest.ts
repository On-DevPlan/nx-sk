import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { isFileId, isFileIdList } from '../detect.ts';

// file 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "file",
  label: "附件",
  short: "附件：简历、证书、扫描件等二进制原件的引用。值是附件 id（`f_…`）数组，物理文件存在 `~/nx-sk/files/`、按 sha256 去重；正文里嵌图用 md 的 `![](f_xxx)`，还没整理的杂乱原件先入 source 袋。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw) ? raw.length > 0 && raw.every(isFileId) : isFileId(raw) || isFileIdList(raw),
  detectRank: 30,
};
