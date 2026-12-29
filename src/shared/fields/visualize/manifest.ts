import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';
import { scenario } from './scenario.ts';

// visualize 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "visualize",
  label: "可视化卡片（HTML 沙箱）",
  short: "可视化卡片：模型写一段自包含 HTML 片段（style + 标记 + script，或只嵌一个 https iframe）在沙箱 iframe 里运行，可交互、可用 viz-chart 画 21 种图。主页只留摘要卡；颜色只能用宿主 CSS 变量，脚本断网且够不到宿主；要管理多场景 × 多风格原型用 html-hub。",

  subcommands: [],
  scenario: scenario,
  getCommand: null,
  detect: null,
  order: 230,
  reference: "B17-可视化卡片",
};

registerFieldManifest(manifest);
