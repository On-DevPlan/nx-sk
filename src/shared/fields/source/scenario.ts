// source（原始资料袋）的**业务场景**（任务 #141 / #149）：把袋子的操作 SOP 放进复制提示词。
//
// 为什么单独一个文件：业务场景是「字段类型自己的特殊含义」——模板方法（shared/fieldScenario.ts）
// 只负责骨架，这里只回答「source 这个字段怎么干活」。内容口径来自
// assets/nx-sk/references/A01-领取source命令（人读版），这里收成 AI 直接能照着跑的步骤：
//   · 命令里带具体条目 id，粘过去就能执行；
//   · 摘要只报条数（待领取 / 已执行 / 执行失败 + 未整理条数），不把袋里的正文拼进提示词；
//   · 任务 #149：领取执行后必须回写状态与产出（done / failed + result），不许一直停在
//     「待领取」；袋里的文字 / 图片 / 文件优先转换成**袋外字段**（条目里的 md / text /
//     file / reference 等），转换完 source update --mapped 留痕；
//   · 脏值（非数组、null 项）一律不抛——面板草稿什么形状都可能。
//
// 本文件零依赖（浏览器与 CLI 共用）：纯字符串拼接。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { imageRefs } from '../md/inline.ts';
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

  // 任务 #149：非命令资料的构成 + 还没整理进字段的条数（只报数字，不拼正文）。
  let textCount = 0;
  let imageCount = 0;
  let fileCount = 0;
  let urlCount = 0;
  let unmapped = 0;
  for (const raw of items) {
    const it = raw as { kind?: unknown; text?: unknown; mapped?: unknown } | null;
    if (!it || typeof it !== 'object' || isCommandItem(it as any)) continue;
    if (it.kind === 'text') {
      if (typeof it.text === 'string' && it.text.trim()) {
        textCount += 1;
        imageCount += imageRefs(it.text).length;
      }
    } else if (it.kind === 'file') fileCount += 1;
    else if (it.kind === 'url') urlCount += 1;
    if (!Array.isArray(it.mapped) || !it.mapped.length) unmapped += 1;
  }

  const info: string[] = [
    '这是条目自带的「原始资料袋」（source）：袋里是 text / file / url 资料；正文以 `nx-sk ` 开头的 text 是命令任务，等你领取执行。',
  ];
  if (Array.isArray(ctx.value)) {
    info.push(
      `当前袋里 ${items.length} 条资料（文字 ${textCount} / 文件 ${fileCount} / 网址 ${urlCount}`
      + `${imageCount ? `，文字内嵌图 ${imageCount} 张` : ''}；未整理到字段 ${unmapped} 条），`
      + `其中命令任务 ${commands.length} 条（待领取 ${counts.pending} / 已执行 ${counts.done} / 执行失败 ${counts.failed}）。`,
    );
  }
  if (fileCount || textCount || imageCount) {
    const kinds: string[] = [];
    if (fileCount) kinds.push(`${fileCount} 个文件`);
    if (textCount) kinds.push(`${textCount} 条文字${imageCount ? `（内含 ${imageCount} 张图片）` : ''}`);
    info.push(
      `整理优先：袋里有 ${kinds.join('、')}——`
      + '优先把它们转换成条目里的其他字段（source 袋外的字段），别让内容一直留在资料袋里。',
    );
  }
  info.push(
    '操作 SOP：',
    `1. 读袋：nx-sk source get ${id} --json（看每条 item 的 id / kind / status / result / mapped）。`,
    `2. 领任务：nx-sk task list --entry ${id} --json（默认只列待领取；--status all 看全部；跨条目用 nx-sk task list）。没有默认条目——之后的每条命令都显式带条目 ${id}。`,
    `3. 执行：命令原文去掉 \`nx-sk \` 前缀就是一条 nx-sk CLI；写之前先加 --dry-run；白名单外（只认 entry add / entry add-field / entry update）按原文意思在本条目上做，参数不全或有歧义就不执行。`,
    `4. 回写状态与产出（必做）：做完立刻 nx-sk task mark ${id} <资料id> --status done --result "产出：做了什么 / 落到哪些字段"（失败用 --status failed --result "原因"；不要猜）；不要把任务一直留在「待领取」状态。`,
    `5. 优先转换成其他字段（袋外字段）：袋是暂存区不是终点——先看 nx-sk entry fields --entry ${id} --json，把袋里的内容整理 / 转换成条目里的其他字段；没有合适的就 nx-sk entry add-field ${id} --name <字段名> --type <类型> 新建：`,
    `   字段 SOP（快速拿到字段的 desc）：不确定用哪种字段 / 怎么用，先 nx-sk field list 看全部字段类型的短描述，再 nx-sk field describe <类型> 拿长描述（完整字段手册）与专属子命令，然后照着 nx-sk entry fields --entry ${id} --json 的现有字段动手。`,
    '   · 文件（kind:file）→ file 字段：写已有附件 id（source get --json 里的 fileId，不用重新 file add）或数组；',
    '   · 文字 / 图片（kind:text，含 markdown 内嵌图 ![说明](f_xxx)）→ md 字段（图文；正文与图片引用原样搬过去）或 text / textarea 字段；',
    '   · 网址（kind:url）→ reference 字段（或写进 md / text）；',
    '   写值：nx-sk entry update 条目id --set "<字段key>=<值>" --dry-run（确认后去掉 --dry-run；md 多行用 --data @body.json）；敏感值走 secret 字段，袋里只留「见〈某字段〉」。',
    `6. 整理留痕：整理进字段后 nx-sk source update ${id} --id <资料id> --mapped <字段key>（袋里原件保留不删）。`,
    `   要改任务原文：nx-sk task update ${id} <资料id> --command "<新命令>"（显式编辑；已执行 / 失败 / 软删的任务会回到待领取并清掉旧结果）。`,
    `7. 收尾自检：nx-sk task list --entry ${id} --json 应无待领取任务（pending=0）。`,
    '纪律：',
    `- 作用域 = 袋所在的条目 ${id}：所有命令都显式带条目（没有默认条目，省略 <ref> 会报「缺少条目定位」）。`,
    '- 原文不改（状态回写）：text 一个字都不动，状态与结果写在 status / result 上；改任务原文只用 task update 显式编辑。',
    '- 袋是明文：密码 / token 等敏感值进密文字段（secret），袋里只写「见〈某字段〉」。',
  );

  return {
    locator: `nx-sk source get ${id} --json`,
    info,
  };
}
