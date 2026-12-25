// html-hub（HTML 原型库）的**业务场景**：告诉 agent 这个字段怎么管理多个原型演示与风格。
//
// 写法口径见 assets/nx-sk/references/B19-HTML原型库.md；本文件零依赖（浏览器与 CLI 共用）。
import type { FieldScenarioContext, FieldScenarioParts } from '../../fieldScenario.ts';
import { formatLocator } from '../../locator.ts';
import { hubCounts, parseHubDoc } from '../../hub.ts';

export function scenario(ctx: FieldScenarioContext): FieldScenarioParts {
  const id = ctx.entryId;
  const key = ctx.key;
  const locator = formatLocator({ kind: 'field', entryId: id, key });
  const fieldArg = `--entry ${id} --field ${key}`;

  let summary = '';
  try {
    const doc = parseHubDoc(ctx.value, 'html-hub');
    if (hubCounts(doc).demos) summary = `当前库：${hubCounts(doc).demos} 个原型演示 / ${hubCounts(doc).styles} 套风格。`;
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是 HTML 原型库（html-hub）：一个字段管理多个 HTML 原型演示（如「登录按钮」「定价卡片」），每个演示可并存多套原型风格（minimal / dark / glass…）横向对比。',
  ];
  if (summary) info.push(summary);

  info.push(
    '值与 visualize 的分工：',
    '· visualize = 单张可视化卡片（一份 html 片段，在沙箱里直接跑）；',
    '· html-hub = 多个 HTML 演示 × 多套原型风格的**资源库**（每个风格三槽位 html / css / js，带编辑历史）。',
    '· 值 = JSON {v:1, schema:"nx-sk/html-hub@1", title, summary, demos:[{id,name,label,desc,tags,activeStyle,styles:[{name,desc,slots:{html,css,js},history}]}]}。',
    '',
    '操作 SOP（CLI 与面板同源）：',
    `1. 先看有什么：nx-sk html-hub list ${fieldArg} --json（名称 / 标签 / 风格数）。`,
    `2. 读某个演示的源码：nx-sk html-hub get ${fieldArg} --demo <演示名> --style <风格> --json（整份字段用 nx-sk resource resolve ${locator} --json）。`,
    `3. 新建演示：nx-sk html-hub add ${fieldArg} --demo <演示名> --label <显示名> --style minimal --code-html '<button>登录</button>' --code-css '.btn{…}' --code-js '…'（长内容写 --code-html @a.html）。`,
    `4. 改源码：nx-sk html-hub put ${fieldArg} --demo <演示名> --style minimal --code-html @btn.html（每次保存把改动前推入该风格的编辑历史，最近 5 条）。`,
    `5. 并排对比多套风格：nx-sk html-hub style add ${fieldArg} --demo <演示名> --style dark --desc '深色版'（可选 --copy-from minimal 复制后改）；nx-sk html-hub style switch ${fieldArg} --demo <演示名> --style dark。`,
    `6. 改坏了回滚：nx-sk html-hub history list ${fieldArg} --demo <演示名> --style minimal → nx-sk html-hub history restore ${fieldArg} --demo <演示名> --style minimal --snapshot <id>。`,
    `7. 删除：nx-sk html-hub style rm ${fieldArg} --demo <演示名> --style dark；nx-sk html-hub rm ${fieldArg} --demo <演示名>（写命令都可先加 --dry-run）。`,
    '',
    '纪律：一个演示只讲一个场景（按钮 / 卡片 / 表单）；多套风格是同一场景的不同实现，别把不同场景塞进同一演示的多个风格里；',
    '改完用第 2 条命令读回确认；面板在 Peek 子页里复刻 nx-ft 的「左三槽位编辑器 + 右实时预览 + 风格切换 + 历史回滚」布局。',
  );

  return {
    locator: `nx-sk html-hub get ${fieldArg} --json`,
    info,
  };
}

