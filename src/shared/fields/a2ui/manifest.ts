import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// a2ui 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "a2ui",
  label: "A2UI 组件面（声明式 UI）",
  short: "AI 产出的可交互界面：A2UI v1.0 的一张 surface —— 邻接表组件树 components[]（必须有 root）+ 数据模型 dataModel，用官方 @a2ui/react 的 basic catalog 组件（Text / Row / Card / Button / TextField / ChoicePicker 等 18 个）渲染。比 artifact 多出组件嵌套、@path 数据绑定与 action 事件，又不像 visualize 那样执行任意 HTML；缺 root / props 不合 schema 时在 Peek 里如实报错。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: 220,
  reference: "B22-A2UI",
};

registerFieldManifest(manifest);
