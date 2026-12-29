import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { GRILL_SCHEMA } from './index.ts';
import { jsonObject } from '../detect.ts';

// grill 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "grill",
  label: "Grill & Ack（对齐确认单）",
  short: "对齐确认单：把需要用户拍板的问题（single / multi / text / confirm 四种题型）写成字段，用户在 Peek 逐题作答并确认。问题、答案与 `ack` 全都在值里，agent 只认 `ack.status === acknowledged`；别拿它藏背景说明或替用户答题。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => { const o = jsonObject(raw); return !!o && (o.schema === GRILL_SCHEMA || Array.isArray(o.questions)); },
  detectRank: 20,
  order: 170,
  reference: "B10-对齐确认单",
};

registerFieldManifest(manifest);
