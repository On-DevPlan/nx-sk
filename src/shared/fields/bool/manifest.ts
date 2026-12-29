import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { BOOL_FALSE, BOOL_TRUE } from '../detect.ts';

// bool 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "bool",
  label: "是/否",
  short: "是/否：是否启用、是否完成、是否确认这类两态开关。值是布尔值；CLI 认 是/否/true/false/1/0/yes/no（大小写不敏感），非法输入报错；面板是勾选框；需要「未知/是/否」三态时改用 select。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: (raw) => { if (typeof raw === 'boolean') return true; const s = String(raw).trim().toLowerCase(); return BOOL_TRUE.includes(s) || BOOL_FALSE.includes(s); },
  detectRank: 40,
  order: 60,
};

registerFieldManifest(manifest);
