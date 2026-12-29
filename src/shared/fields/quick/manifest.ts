import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { QUICK_SCHEMA } from './index.ts';
import { jsonObject } from '../detect.ts';

// quick 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "quick",
  label: "快速响应（左贴右答）",
  short: "快速响应：左栏贴原文、右栏按提示词模板（`{{input}}` 占位）流式生成答案的小工作台。模板、当前输入输出与历史轮次全住在值里；模型连接配置走设置表而不是字段值；结构化多块回答用 artifact，长期正文用 md。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => { const o = jsonObject(raw); return !!o && (o.schema === QUICK_SCHEMA || (Array.isArray(o.turns) && typeof o.prompt === 'string')); },
  detectRank: 21,
  order: 190,
  reference: "B13-快速响应",
};

registerFieldManifest(manifest);
