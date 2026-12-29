import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// secret 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "secret",
  label: "密文",
  short: "密文：密码、token、证件号、密钥这类敏感标量。值是一个字符串，落盘 AES-256-GCM 密文，读出默认原文、加 `--mask` 打码；键名像凭据（密码/令牌/密钥/账号…）会自动建成 secret；清单与表格的敏感列走同一条加密边界。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 120,
  reference: "B06-密文",
};

registerFieldManifest(manifest);
