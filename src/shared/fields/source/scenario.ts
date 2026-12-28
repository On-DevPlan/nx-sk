// source（原始资料袋）的**业务场景**（任务 #141 / #149 / #192）：把袋子的操作 SOP 放进复制提示词。
//
// 为什么单独一个文件：业务场景是「字段类型自己的特殊含义」——模板方法（shared/fieldScenario.ts）
// 只负责骨架，这里只回答「source 这个字段怎么干活」。内容口径来自
// assets/nx-sk/references/A01-领取source命令（人读版），这里收成 AI 直接能照着跑的步骤：
//   · 任务 #192：source 里**只有两种区块**——任务（task）与附件（file）；袋里都是草稿，
//     所有内容都必须结构化进条目里的字段（source 只是暂存的地方）；
//   · 命令里带具体条目 id，粘过去就能执行；先 `nx-sk field list` 初始化上下文；
//   · 摘要只报条数（任务 / 附件 / 状态 / 未整理条数），不把袋里的正文拼进提示词；
//   · 任务天然有 ack（ackAt）；附件也有 ack 与状态；任务携带附件（files）时，
//     任务完成（done）会把它携带的附件一起标为完成；
//   · 任务 #149：领取执行后必须回写状态与产出（done / failed + result），不许一直停在
//     「待领取」；袋里的内容优先转换成**袋外字段**（条目里的 md / table / file / text 等），
//     有现成的表格字段就用表格字段，不要用 md 表格；转换完 source update --mapped 留痕；
//   · 脏值（非数组、null 项）一律不抛——面板草稿什么形状都可能。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { imageRefs } from '../md/inline.ts';
import { commandStatus, isCommandItem, isCommandStatus, isCommandText } from './command.ts';

/** 老 kind（text / url）与新的 task 都按任务读（归一前也可能把原始值传进来）。 */
function isTaskLike(it: any): boolean {
  if (!it || typeof it !== 'object') return false;
  if (isCommandItem(it)) return true;
  return it.kind === 'text' || it.kind === 'url';
}

/** 与 core 的归一同一口径：老 text / url 非命令是草稿，其它按自带 status（缺省待领取）。 */
function taskStatusOf(it: any): string {
  if (isCommandStatus(it?.status)) return String(it.status);
  if ((it?.kind === 'text' || it?.kind === 'url') && !isCommandText(it?.text ?? it?.url)) return 'draft';
  return commandStatus(it);
}

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const items: unknown[] = Array.isArray(ctx.value) ? ctx.value : [];
  const tasks = items.filter((x) => isTaskLike(x));
  const counts: Record<string, number> = { draft: 0, pending: 0, done: 0, failed: 0, deleted: 0 };
  for (const c of tasks) {
    const st = taskStatusOf(c);
    counts[st] = (counts[st] || 0) + 1;
  }

  // 任务 #192：只有两种区块——任务 + 附件；未整理进字段的条数（只报数字，不拼正文）。
  let fileCount = 0;
  let imageCount = 0;
  let unmapped = 0;
  for (const raw of items) {
    const it = raw as { kind?: unknown; text?: unknown; mapped?: unknown } | null;
    if (!it || typeof it !== 'object') continue;
    if (!isTaskLike(it) && it.kind === 'file') fileCount += 1;
    if (typeof it.text === 'string' && it.text.trim()) imageCount += imageRefs(it.text).length;
    if (!Array.isArray(it.mapped) || !it.mapped.length) unmapped += 1;
  }

  const info: string[] = [
    '这是条目自带的「原始资料袋」（source）：袋里都是**草稿**，只有两种区块——任务（task）与附件（file）。'
    + '所有内容都必须整理 / 结构化进条目里的字段；source 只是暂存和中转的地方，不是终点。',
  ];
  if (Array.isArray(ctx.value)) {
    info.push(
      `当前袋里 ${tasks.length} 个任务（待领取 ${counts.pending} / 已执行 ${counts.done} / 执行失败 ${counts.failed} / 草稿 ${counts.draft}）`
      + ` + ${fileCount} 个附件${imageCount ? `（任务内嵌图 ${imageCount} 张）` : ''}；未整理到字段 ${unmapped} 条。`,
    );
  }
  if (fileCount || imageCount) {
    const parts: string[] = [];
    if (fileCount) parts.push(`${fileCount} 个附件`);
    if (imageCount) parts.push(`${imageCount} 张任务内嵌图`);
    info.push(
      `整理优先：袋里有 ${parts.join('、')}——优先把它们转换成条目里的字段（如 file 字段 / 表格），`
      + '别让内容一直留在资料袋里。',
    );
  }
  info.push(
    '操作 SOP：',
    '0. 初始化上下文（先做）：nx-sk field list —— 看全部字段类型的短描述，知道条目里有哪些字段类型可用；不确定某个类型怎么用，再 nx-sk field describe <类型> 拿长描述（完整字段手册）与专属子命令。',
    `1. 读袋：nx-sk source get ${id} --json（看每条 item 的 id / kind（task 任务 | file 附件）/ status / result / ackAt / files（任务携带的附件 id））。`,
    `2. 领任务：nx-sk task list --entry ${id} --json（默认只列待领取；--status all 看全部；跨条目用 nx-sk task list）。没有默认条目——之后的每条命令都显式带条目 ${id}。`,
    `3. 执行：任务正文去掉 \`nx-sk \` 前缀就是一条 nx-sk CLI；写之前先加 --dry-run；白名单外（只认 entry add / entry add-field / entry update）按原文意思在本条目上做，参数不全或有歧义就不执行。`,
    `4. 回写状态与产出（必做）：做完立刻 nx-sk task mark ${id} <任务id> --status done --result "产出：做了什么 / 落到哪些字段"（失败用 --status failed --result "原因"；不要猜）；不要把任务一直留在「待领取」状态。任务完成（done）会把它携带的附件（files）一起标为完成（done）——附件也有入袋回执 ackAt 与状态（pending 已收下 / done 已完成）。`,
    `5. 所有内容都要结构化进条目字段（袋外字段）：source 里都是草稿，别把内容留在袋里——先 nx-sk entry fields --entry ${id} --json 看现有字段，把任务 / 附件整理 / 转换成条目里的字段；有现成的表格字段就用表格字段，不要用 md 表格；没有合适的就 nx-sk entry add-field ${id} --name <字段名> --type <类型> 新建：`,
    `   字段 SOP（快速拿到字段的 desc）：先 nx-sk field list 看全部字段类型的短描述，再 nx-sk field describe <类型> 拿长描述（完整字段手册）与专属子命令，然后照着 nx-sk entry fields --entry ${id} --json 的现有字段动手。`,
    '   · 附件（kind:file）→ file 字段：写已有附件 id（source get --json 里的 fileId，不用重新 file add）或数组；',
    '   · 任务（kind:task）的正文 / 图片（markdown 内嵌图 ![说明](f_xxx)）→ md 字段（图文；正文与图片引用原样搬过去）或 text / textarea 字段；',
    '   写值：nx-sk entry update 条目id --set "<字段key>=<值>" --dry-run（确认后去掉 --dry-run；md 多行用 --data @body.json）；敏感值走 secret 字段，袋里只留「见〈某字段〉」。',
    `6. 整理留痕：整理进字段后 nx-sk source update ${id} --id <资料id> --mapped <字段key>（袋里原件保留不删）。`,
    `   要改任务原文：nx-sk task update ${id} <任务id> --command "<新任务>"（显式编辑；已执行 / 失败 / 软删的任务会回到待领取并清掉旧结果，携带的附件也退回待处理）。`,
    `7. 收尾自检：nx-sk task list --entry ${id} --json 应无待领取任务（pending=0）。`,
    '纪律：',
    `- 作用域 = 袋所在的条目 ${id}：所有命令都显式带条目（没有默认条目，省略 <ref> 会报「缺少条目定位」）。`,
    '- 原文不改（状态回写）：任务正文一个字都不动，状态与结果写在 status / result 上；改任务原文只用 task update 显式编辑。',
    '- 袋是明文：密码 / token 等敏感值进密文字段（secret），袋里只写「见〈某字段〉」。',
  );

  return {
    locator: `nx-sk source get ${id} --json`,
    info,
  };
}
