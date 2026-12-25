import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';

// select 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "select",
  label: "单选",
  short: "单选：状态、优先级、分类这类从候选里选一个的字符串标量。值是一个字符串，options 只是面板下拉的**候选不是白名单**——候选外的真实值也能写入并显示成「当前值」；要可多选 / 自由标签用 tags，要强校验候选用 table 的 select 列。",
  long: description,
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
};
