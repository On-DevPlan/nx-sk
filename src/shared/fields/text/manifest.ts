import { registerFieldManifest } from '../spec.ts';
import type { FieldManifest } from '../types.ts';

// text 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 目录内自声明并在模块求值时自注册；中央不再维护 import 表与类型清单。
export const manifest: FieldManifest = {
  type: "text",
  label: "单行文本",
  short: "单行文本：姓名、标题、编号、链接、型号这类「一行短值」的标量。值是一个字符串，不解析 Markdown、也没有多行排版语义；要成段纯文本用 textarea，要标题/待办/图片的 Markdown 用 md，要横切分类用 tags。",

  subcommands: [],
  scenario: null,
  getCommand: null,
  scalar: true,
  detect: () => true,
  detectRank: 1000,
  order: 10,
};

registerFieldManifest(manifest);
