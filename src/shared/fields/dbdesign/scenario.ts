// dbdesign（数据库设计画布）的**业务场景**（任务 #141 / #143）：在复制提示词里强调用户的评论。
//
// 用户原话：「比如 dbdesign 就可以在提示词当中强调一下用户的评论——对于 db 这个字段，
// 用户的评论要求和 AI 生成的备注不是同级的，用户评论要求更高级。」以及第 3 轮反馈：
// 「ai 生成的评论和用户的评论采用不同的 json 字段，ui 显示也需要不同。」
// 所以这段 SOP 的第一条纪律就是优先级与分字段：画布上的 notes 是人写的「要求」，
// AI 自己的评论住 aiNotes（`dbdesign note --ai`）、表 / 列上的 comment 是 AI 生成的备注
// （说明性文字）——都不是同一回事，冲突时以用户评论为准。
//
// 命令口径来自 assets/nx-sk/references/B14-数据库设计 与 shared/fields/dbdesign/prompt.ts（单条评论提示词）。
// 脏值（非对象 / 字符串）经 parseDbDesign 收口，不抛。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { dbDesignSummary, parseDbDesign } from './index.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const key = ctx.key;

  let summary = '';
  try {
    const doc = parseDbDesign(ctx.value);
    if (doc.tables.length || doc.notes.length || doc.aiNotes.length) summary = `当前画布：${dbDesignSummary(doc)}。`;
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是数据库设计画布（dbdesign）：值 = 表 / 列 / 外键 + 用户评论（notes，可挂在表、列或整张设计上）+ AI 评论（aiNotes，单独的 JSON 字段）。',
  ];
  if (summary) info.push(summary);
  info.push(
    '操作 SOP：',
    `1. 读整张图 + 问题清单 + 用户评论（notes）+ AI 评论（aiNotes）：nx-sk dbdesign get --entry ${id} --field ${key} --json。`,
    `2. 按用户评论改图：先 get 全量，改完整份写回 nx-sk dbdesign set --entry ${id} --field ${key} --keep-notes --data @design.json（--keep-notes 保住旧评论并分别合并 notes / aiNotes，别把评论丢了）。`,
    `3. 只读某一条评论：nx-sk dbdesign get --entry ${id} --field ${key} --note <评论id> --json（人读输出只列最近 10 条且不带 id，评论一多就得靠 --note）。`,
    `4. 改完留痕：nx-sk dbdesign note --entry ${id} --field ${key} --ai --table <表id> --text "已按评论…"（--ai 写进 aiNotes，别混进用户评论 notes；列级再加 --column <列id>；都不给 = 整张设计）。`,
    `5. 出 DDL：nx-sk dbdesign export --entry ${id} --field ${key} --dialect postgresql（或 mysql）。`,
    '优先级（重要）：用户在画布上写的评论（notes）是「要求」，优先级最高，改图以它为准；AI 生成的评论（aiNotes）与 AI 生成的表 / 列备注（comment 字段）都只是说明 / 留痕，不是用户要求，两者不是同一回事，用户评论要求更高级——冲突时听用户评论。',
    '不要删除、改写或合并用户的评论，也不要把说明性文字写进 notes（留痕只用 dbdesign note --ai 写入 aiNotes）；只动评论指向的表 / 列，不要顺手重排整张图；改完先看 get 返回的 problems（表名重复 / 引用不存在 / 表没有列）。',
  );

  return {
    locator: `nx-sk dbdesign get --entry ${id} --field ${key} --json`,
    info,
  };
}
