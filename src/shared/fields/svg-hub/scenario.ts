// svg-hub（SVG 演示库）的**业务场景**：告诉 agent 这个字段怎么管理多个 SVG 演示与风格。
//
// 写法口径见 assets/nx-sk/references/B18-SVG演示库.md；本文件零依赖（浏览器与 CLI 共用）。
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
    const doc = parseHubDoc(ctx.value, 'svg-hub');
    if (hubCounts(doc).demos) summary = `当前库：${hubCounts(doc).demos} 个 SVG 演示 / ${hubCounts(doc).styles} 套风格。`;
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是 SVG 演示库（svg-hub）：一个字段管理多套 SVG 演示（图标 / 品牌标 / 带动画的图形），每个演示可并存多套风格（slots: svg / css / js），横向对比并保留编辑历史。',
  ];
  if (summary) info.push(summary);

  info.push(
    '与 visualize 的分工：',
    '· visualize = 单张可视化卡片（一段 HTML 片段在沙箱里跑）；',
    '· svg-hub = 多枚 SVG 演示 × 多套风格的**资源库**（每个风格三槽位 svg / css / js，带编辑历史）。',
    '· 值 = JSON {v:1, schema:"nx-sk/svg-hub@1", title, summary, demos:[{id,name,label,desc,tags,activeStyle,styles:[{name,desc,slots:{svg,css,js},history}]}]}。',
    '',
    '操作 SOP（CLI 与面板同源）：',
    `1. 先看有什么：nx-sk svg-hub list ${fieldArg} --json（名称 / 标签 / 风格数）。`,
    `2. 读某枚 SVG 的源码：nx-sk svg-hub get ${fieldArg} --demo <演示名> --style <风格> --json（整份字段用 nx-sk resource resolve ${locator} --json）。`,
    `3. 新建演示：nx-sk svg-hub add ${fieldArg} --demo <演示名> --label <显示名> --style line --code-svg @icon.svg（长内容写 --code-svg @a.svg，--code-css / --code-js 可选）。`,
    `4. 改源码：nx-sk svg-hub put ${fieldArg} --demo <演示名> --style line --code-svg @icon.svg（每次保存把改动前推入该风格的编辑历史，最近 5 条）。`,
    `5. 并排对比多套风格：nx-sk svg-hub style add ${fieldArg} --demo <演示名> --style duotone --desc '双色版'（可选 --copy-from line 复制后改）；nx-sk svg-hub style switch ${fieldArg} --demo <演示名> --style duotone。`,
    `6. 改坏了回滚：nx-sk svg-hub history list ${fieldArg} --demo <演示名> --style line → nx-sk svg-hub history restore ${fieldArg} --demo <演示名> --style line --snapshot <id>。`,
    `7. 删除：nx-sk svg-hub style rm ${fieldArg} --demo <演示名> --style duotone；nx-sk svg-hub rm ${fieldArg} --demo <演示名>（写命令都可先加 --dry-run）。`,
    '',
    '纪律：颜色优先用 currentColor / CSS 变量，让演示跟随主题；svg 槽位写完整的 <svg> 元素（带 viewBox）；',
    '改完用第 2 条命令读回确认；面板在 Peek 子页里提供代码编辑器 + 实时预览 + 风格切换 + 历史回滚。',
  );

  return {
    locator: `nx-sk svg-hub get ${fieldArg} --json`,
    info,
  };
}
