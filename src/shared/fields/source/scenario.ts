// source（原始资料袋）的**业务场景**（任务 #141）：把袋子的简单操作 SOP 放进复制提示词。
//
// 为什么单独一个文件：业务场景是「字段类型自己的特殊含义」——模板方法（shared/fieldScenario.ts）
// 只负责骨架，这里只回答「source 这个字段怎么干活」。内容口径来自
// assets/nx-sk/references/A01-领取source命令（人读版），这里收成 AI 直接能照着跑的步骤：
//   · 命令里带具体条目 id，粘过去就能执行；
//   · 摘要只报条数（待领取 / 已执行 / 执行失败），不把袋里的正文拼进提示词；
//   · 脏值（非数组、null 项）一律不抛——面板草稿什么形状都可能。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { commandStatus, isCommandItem } from './command.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const items: unknown[] = Array.isArray(ctx.value) ? ctx.value : [];
  const commands = items.filter((x) => isCommandItem(x as any));
  const counts: Record<string, number> = { draft: 0, pending: 0, done: 0, failed: 0, deleted: 0 };
  for (const c of commands) {
    const st = commandStatus(c as any);
    counts[st] = (counts[st] || 0) + 1;
  }

  const info: string[] = [
    '这是条目自带的「原始资料袋」（source）：袋里是 text / file / url 资料；正文以 `nx-sk ` 开头的 text 是命令任务，等你领取执行。',
  ];
  if (Array.isArray(ctx.value)) {
    info.push(
      `当前袋里 ${items.length} 条资料，其中命令任务 ${commands.length} 条`
      + `（待领取 ${counts.pending} / 已执行 ${counts.done} / 执行失败 ${counts.failed}）。`,
    );
  }
  info.push(
    '操作 SOP：',
    `1. 读袋：nx-sk source get ${id} --json（看每条 item 的 id / kind / status / result）。`,
    `2. 领任务：nx-sk task list --entry ${id} --json（默认只列待领取；--status all 看全部；跨条目用 nx-sk task list）。`,
    `3. 执行：命令原文去掉 \`nx-sk \` 前缀就是一条 nx-sk CLI；写之前先加 --dry-run；白名单外（只认 entry add / entry add-field / entry update）按原文意思在本条目上做，参数不全或有歧义就不执行。`,
    `4. 回写：nx-sk task mark ${id} <资料id> --status done --result "做了什么"（失败用 --status failed --result "原因"；不要猜）。`,
    `5. 整理留痕：把资料整理进字段后 nx-sk source update ${id} --id <资料id> --mapped <字段key>。`,
    '纪律：',
    `- 默认作用域 = 袋所在的条目：先 nx-sk setting set --set defaultEntry=${id}，之后省略 <ref> 的命令都落在它上。`,
    '- 原文不改：text 一个字都不动，状态与结果写在 status / result 上。',
    '- 袋是明文：密码 / token 等敏感值进密文字段（secret），袋里只写「见〈某字段〉」。',
  );

  return {
    locator: `nx-sk source get ${id} --json`,
    info,
  };
}
