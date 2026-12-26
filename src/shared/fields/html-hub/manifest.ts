import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { scenario } from './scenario.ts';
import { HUB_SCHEMAS, hubSubcommands } from '../../hub.ts';
import { jsonObject } from '../detect.ts';

// html-hub 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "html-hub",
  label: "HTML 原型库（多风格切换）",
  short: "HTML 原型库：一个字段管理多个 HTML 原型演示（登录按钮、定价卡片…），每个演示可并存多套原型风格（slots: html / css / js）做横向对比并保留最近 5 条编辑历史；字段 JSON 只存元数据 + `long-data:<id>` 链接（长内容住内置 field_data_long，一套风格一条，点开才按需加载）；另支持文件链接模式指向 ~/nx-sk/html-hub/ 的本地 html/目录组。CLI `html-hub ...` 与面板 Peek 工作台同源；单张卡片用 visualize。",
  long: description,
  subcommands: hubSubcommands('html-hub'),
  scenario: scenario,
  getCommand: (c) => `nx-sk html-hub get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => jsonObject(raw)?.schema === HUB_SCHEMAS['html-hub'],
  detectRank: 10,
};
