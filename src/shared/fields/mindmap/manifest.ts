import type { FieldSpec } from '../types.ts';
import { description } from './description.generated.ts';
import { scenario } from './scenario.ts';
import { MINDMAP_SCHEMA } from './index.ts';
import { isPlainRow, jsonObject } from '../detect.ts';

// mindmap 的共享规格 manifest：类型独有的标签 / 描述 / 业务场景 / 专用读命令 / 推断 detector。
// 中央只在 shared/fields/spec.ts 做机械聚合；这里不再有第二个真相。
export const manifest: FieldSpec = {
  type: "mindmap",
  label: "思维导图（可拖拽画布）",
  short: "思维导图：Mind Elixir 的节点树 JSON（topic / children / note / tags 等），带标题与方向。主页只露入口卡，画布编辑在 Peek 子页；支持与 Markdown 大纲互转（`mindmap import / export`），改图先 get、保留 id 再整体 set。",
  long: description,
  subcommands: [{"cli":"mindmap get","summary":"读节点树与规模摘要"},{"cli":"mindmap set","summary":"整份写入节点树 JSON"},{"cli":"mindmap import","summary":"从 Markdown 大纲导入"},{"cli":"mindmap export","summary":"导出成 Markdown 大纲"}],
  scenario: scenario,
  getCommand: (c) => `nx-sk mindmap get --entry ${c.entryId} --field ${c.key} --json`,
  detect: (raw) => {
      const o = jsonObject(raw);
      if (!o) return false;
      if (o.schema === MINDMAP_SCHEMA) return true;
      const nd = o.nodeData;
      if (isPlainRow(nd) && typeof nd.topic === 'string') return true;
      if (isPlainRow(o.root) && typeof o.root.topic === 'string') return true;
      return typeof o.topic === 'string' && Array.isArray(o.children);
    },
  detectRank: 23,
};
