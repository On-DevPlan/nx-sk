import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';
import { DBDESIGN_SCHEMA } from './index.ts';
import { jsonObject } from '../detect.ts';

// dbdesign 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "dbdesign",
  label: "数据库设计（可视化画布）",
  short: "数据库设计：可拖动的表结构画布，值是表 / 列 / 外键 / 用户评论 notes / AI 评论 aiNotes 的 JSON。支持从 SQL 导入、自动布局与导出 PostgreSQL / MySQL 建表语句；agent 用 `dbdesign get` 读图，用 `dbdesign set --keep-notes` 整份写回。",

  subcommands: [{"cli":"dbdesign get","summary":"读整份设计（含问题清单与评论）"},{"cli":"dbdesign set","summary":"整份写回设计"},{"cli":"dbdesign import","summary":"从 SQL 生成设计"},{"cli":"dbdesign parse","summary":"预览 SQL 解析结果（不落盘）"},{"cli":"dbdesign layout","summary":"按外键自动布局"},{"cli":"dbdesign note","summary":"追加表 / 列评论（--ai 写 AI 评论）"},{"cli":"dbdesign export","summary":"导出 PostgreSQL / MySQL 建表语句"}],
  scenario: scenario,
  getCommand: (c) => `nx-sk dbdesign get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => { const o = jsonObject(raw); return !!o && (o.schema === DBDESIGN_SCHEMA || (Array.isArray(o.tables) && o.tables.length > 0)); },
  detectRank: 22,
  order: 200,
  reference: "B14-数据库设计",
};

registerFieldManifest(manifest);
