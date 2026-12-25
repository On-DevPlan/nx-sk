import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { GRILL_SCHEMA } from './index.ts';
import { jsonObject } from '../detect.ts';

// grill 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "grill",
  label: "Grill & Ack（对齐确认单）",
  short: "对齐确认单：把需要用户拍板的问题（single / multi / text / confirm 四种题型）写成字段，用户在 Peek 逐题作答并确认。问题、答案与 `ack` 全都在值里，agent 只认 `ack.status === acknowledged`；别拿它藏背景说明或替用户答题。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: (raw) => { const o = jsonObject(raw); return !!o && (o.schema === GRILL_SCHEMA || Array.isArray(o.questions)); },
  detectRank: 20,
};
