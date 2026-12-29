import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';
import { HUB_SCHEMAS, hubSubcommands } from '../../hub.ts';
import { jsonObject } from '../detect.ts';

// html-hub 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "html-hub",
  label: "HTML 原型库（多风格切换）",
  short: "HTML 原型库：一个字段管理多个 HTML 原型演示（登录按钮、定价卡片…），每个演示可并存多套原型风格（slots: html / css / js）做横向对比并保留最近 5 条编辑历史；字段 JSON 只存卡片 / 风格元数据 + 演示级 data: \"long-data:<id>\" 链接（一张入口卡片一条记录住内置 field_data_long，装该演示下全部风格的 slots + 历史，点开卡片才按需加载）；另支持文件链接模式指向 ~/nx-sk/html-hub/ 的本地 html/目录组。CLI `html-hub ...` 与面板 Peek 工作台同源；单张卡片用 visualize。",
  subcommands: hubSubcommands('html-hub'),
  scenario: scenario,
  getCommand: (c) => `nx-sk html-hub get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => jsonObject(raw)?.schema === HUB_SCHEMAS['html-hub'],
  detectRank: 10,
  order: 250,
  reference: "B19-HTML原型库",
};

registerFieldManifest(manifest);
