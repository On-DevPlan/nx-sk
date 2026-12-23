// mindmap（思维导图）的**业务场景**：告诉 AI 怎么读写一棵导图、怎么用 Markdown 大纲互转。
//
// 用户要的是「AI 时代的思维导图」：既可以在面板 Peek 里拖拽编辑，也可以让模型直接产出一段
// Markdown 大纲导入（markmap / Mind Elixir Plaintext 的思路），或把现有导图导出成 Markdown
// 继续喂给下一个模型。命令口径来自 assets/nx-sk/references/B16-思维导图 与 modules/mindmap。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { mindMapSummary, parseMindMap } from './index.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const key = ctx.key;

  let summary = '';
  try {
    const doc = parseMindMap(ctx.value);
    if (String(doc.nodeData?.topic || '').trim() || (doc.nodeData?.children?.length ?? 0) > 0) {
      summary = `当前导图：${mindMapSummary(doc)}。`;
    }
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是思维导图（mindmap）：值 = 节点树 JSON（nodeData：topic / id / children…）+ 标题 / 方向（0 左 / 1 右 / 2 两侧 / 3 下）。画布在面板的 Peek 子页里编辑。',
  ];
  if (summary) info.push(summary);
  info.push(
    '操作 SOP：',
    `1. 读整张导图（含节点数 / 层数 / 节点树）：nx-sk mindmap get --entry ${id} --field ${key} --json。`,
    `2. 整份改图：先 get 全量，改完整的 nodeData 后用 nx-sk mindmap set --entry ${id} --field ${key} --data @map.json 写回（--dry-run 先演练）。`,
    `3. 用 Markdown 大纲导入（推荐给模型生成）：nx-sk mindmap import --entry ${id} --field ${key} --markdown @outline.md（# 标题 + - 缩进列表；会替换整张导图）。`,
    `4. 导出成 Markdown 大纲（给别人 / 下一个模型）：nx-sk mindmap export --entry ${id} --field ${key}（--json 拿结构）。`,
    '纪律：不要凭空改节点 id（画布靠 id 保持选中与展开状态）；导出 Markdown 只保留 topic，note / tags 等扩展字段留在 JSON 里；改完用 mindmap get 确认节点数与层级。',
  );

  return {
    locator: `nx-sk mindmap get --entry ${id} --field ${key} --json`,
    info,
  };
}
