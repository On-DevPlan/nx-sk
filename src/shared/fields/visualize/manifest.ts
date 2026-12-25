import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { scenario } from './scenario.ts';

// visualize 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "visualize",
  label: "可视化卡片（HTML 沙箱）",
  short: "可视化卡片：模型写一段自包含 HTML 片段（style + 标记 + script，或只嵌一个 https iframe）在沙箱 iframe 里运行，可交互、可用 viz-chart 画 21 种图。主页只留摘要卡；颜色只能用宿主 CSS 变量，脚本断网且够不到宿主；要管理多场景 × 多风格原型用 html-hub。",
  long: description,
  subcommands: [],
  scenario: scenario,
  getCommand: null,
  detect: null,
};
