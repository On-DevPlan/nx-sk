import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { scenario } from './scenario.ts';
import { HUB_SCHEMAS, hubSubcommands } from '../../hub.ts';
import { jsonObject } from '../detect.ts';

// svg-hub 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "svg-hub",
  label: "SVG 演示库（多风格切换）",
  short: "SVG 演示库：一个字段管理多枚 SVG 演示（图标 / 品牌标 / 带动画图形），每个演示可并存多套风格（slots: svg / css / js）并保留最近 5 条编辑历史。CLI `svg-hub list/get/add/put/style/history` 与面板 Peek 工作台同源；单张 HTML 卡片用 visualize。",
  long: description,
  subcommands: hubSubcommands('svg-hub'),
  scenario: scenario,
  getCommand: (c) => `nx-sk svg-hub get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => jsonObject(raw)?.schema === HUB_SCHEMAS['svg-hub'],
  detectRank: 10,
};
