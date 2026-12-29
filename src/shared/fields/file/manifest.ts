import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { isFileId, isFileIdList } from '../detect.ts';

// file 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "file",
  label: "附件",
  short: "附件：简历、证书、扫描件等二进制原件的引用。值是附件 id（`f_…`）数组，物理文件存在 `~/nx-sk/files/`、按 sha256 去重；正文里嵌图用 md 的 `![](f_xxx)`，还没整理的杂乱原件先入 source 袋。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => Array.isArray(raw) ? raw.length > 0 && raw.every(isFileId) : isFileId(raw) || isFileIdList(raw),
  detectRank: 30,
  order: 130,
  reference: "B04-附件",
};

registerFieldManifest(manifest);
