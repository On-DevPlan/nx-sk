import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// artifact 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "artifact",
  label: "AI Artifact（字段化回答）",
  short: "AI 回答：一段受约束的结构化 block 数组（标题 / 指标 / 表格 / 时间线等），带 title / summary / tags 元信息。主页只露摘要卡，正文在 Peek 按块渲染器展示，未知块类型自动降级成文本；自由形状或要交互的卡片用 visualize。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 180,
  reference: "B08-AI回答",
};

registerFieldManifest(manifest);
