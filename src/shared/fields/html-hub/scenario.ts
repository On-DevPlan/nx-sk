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
  let linked = 0;
  try {
    const doc = parseHubDoc(ctx.value, 'html-hub');
    const counts = hubCounts(doc);
    linked = doc.demos.reduce((n, d) => n + d.styles.filter((s) => s.link).length, 0);
    if (counts.demos) {
      summary = `当前库：${counts.demos} 个原型演示 / ${counts.styles} 套风格`
        + `${linked ? `（其中 ${linked} 套走文件链接模式）` : ''}。`;
    }
  } catch { /* 脏值不抛：没有摘要也照样给 SOP */ }

  const info: string[] = [
    '这是 HTML 原型库（html-hub）：一个字段管理多个 HTML 原型演示（如「登录按钮」「定价卡片」），每个演示可并存多套原型风格（minimal / dark / glass…）横向对比。',
  ];
  if (summary) info.push(summary);

  info.push(
    '两种源码模式都支持（同一字段里可混用，按风格各自选择）：',
    '· 内联模式（简单场景）：HTML / CSS / JS 放进该风格的 slots（html / css / js 三槽位）；长内容实际住在**内置长数据区**（field_data_long）。',
    '· 文件链接模式（复杂场景：本地文件组）：一个演示 = 一个 .html 文件（简单）或一个目录组（index.html + css/js，复杂）；',
    '  文件放在 `~/nx-sk/html-hub/`——**与附件中心 `~/nx-sk/files/` 并列**的目录里；字段里只存相对 `~/nx-sk/html-hub/` 的链接 styles[].link = {html, css?, js?}，不把源码复制进 JSON。',
    '',
    '值与存储（v17 长数据分片：一张入口卡片一条 long-data）：',
    '· 字段 JSON 只存轻量元数据（demo / style 的 name / desc / tags / activeStyle / 文件链接 link / historyCount），',
    '  每个演示（= 画廊里的一张入口卡片 / 一个展示入口页）用 `data: "long-data:<id>"` 指向内置长数据区里的一条记录',
    '  （一条 long-data = 这张卡片的整张内容：该演示下全部风格的 slots + 编辑历史；ext 里是各风格的 sizes / historyCount）；',
    '· long-data 用定位符 `long-data:<id>`（内置键值对区，像附件库但数据在库内，不做版本管理）；',
    '  字段读取不回填长内容（entry get / 列表只看到链接）；点开某张卡片才按链接加载它的整张内容；',
    '· 字段历史（field_history）仍保留每个版本的完整快照，恢复时再拆回字段链接 + 长数据；',
    '· 值形状（紧凑）≈ {v:1, schema:"nx-sk/html-hub@1", title, summary, demos:[{id,name,label,desc,tags,activeStyle,data:"long-data:<id>",sig,styles:[{name,desc,link?,historyCount}]}]}；',
    '  面板查看 long-data：nx-sk long-data get long-data:<id>；按归属字段值行分批列：nx-sk long-data list --field-data-id <field_data.id> --limit 20 --offset 0。',
    '',
    '值与 visualize 的分工：',
    '· visualize = 单张可视化卡片（一份 html 片段，在沙箱里直接跑）；',
    '· html-hub = 多个 HTML 演示 × 多套原型风格的**资源库**（每个风格三槽位 html / css / js，带编辑历史）。',
    '',
    '操作 SOP（CLI 与面板同源）：',
    `1. 先看有什么：nx-sk html-hub list ${fieldArg} --json（名称 / 标签 / 风格数；文件链接风格带 link 与大小）。`,
    `2. 读某个演示的源码：nx-sk html-hub get ${fieldArg} --demo <演示名> --style <风格> --json（按该演示的 data 链接从长数据加载 slots；文件链接按 link 读盘；加 --all-styles 一次读整张卡片全部风格；整份字段用 nx-sk resource resolve ${locator} --json，只出元数据 + 链接）。`,
    `3. 新建内联演示：nx-sk html-hub add ${fieldArg} --demo <演示名> --label <显示名> --style minimal --code-html '<button>登录</button>' --code-css '.btn{…}' --code-js '…'（长内容写 --code-html @a.html）。`,
    `4. 新建文件链接演示（导入本地 html 文件或目录到 ~/nx-sk/html-hub/）：nx-sk html-hub add ${fieldArg} --demo <演示名> --label <显示名> --file ./login.html（或 --file ./login-group/）；也可给已在 ~/nx-sk/html-hub/ 里的相对路径直接引用。`,
    `5. 已有演示改成文件链接 / 转回内联：nx-sk html-hub link ${fieldArg} --demo <演示名> --style minimal --file <路径>；nx-sk html-hub unlink ${fieldArg} --demo <演示名> --style minimal（把文件内容写回 JSON slots）。`,
    `6. 改内联源码：nx-sk html-hub put ${fieldArg} --demo <演示名> --style minimal --code-html @btn.html（每次保存把改动前推入该风格的编辑历史，最近 5 条；文件链接模式下 put 会写回链接的本地文件）。`,
    `7. 并排对比多套风格：nx-sk html-hub style add ${fieldArg} --demo <演示名> --style dark --desc '深色版'（可选 --copy-from minimal 复制后改）；nx-sk html-hub style switch ${fieldArg} --demo <演示名> --style dark。`,
    `8. 改坏了回滚：nx-sk html-hub history list ${fieldArg} --demo <演示名> --style minimal → nx-sk html-hub history restore ${fieldArg} --demo <演示名> --style minimal --snapshot <id>（文件链接模式会同时把快照写回本地文件）。`,
    `9. 删除：nx-sk html-hub style rm ${fieldArg} --demo <演示名> --style dark；nx-sk html-hub rm ${fieldArg} --demo <演示名>（写命令都可先加 --dry-run；文件保留在 ~/nx-sk/html-hub/，不自动删）。`,
    '',
    '纪律：一个演示只讲一个场景（按钮 / 卡片 / 表单）；多套风格是同一场景的不同实现，别把不同场景塞进同一演示的多个风格里, 也不要把不同风格放在一个html里 不要html自包含多种风格；',
    '内联模式与文件链接模式互斥（--file 与 --code-* 不能同时给）；文件链接模式的风格在面板里是只读预览（源码请改本地文件或用 put 写回）；',
    '改完用第 2 条命令读回确认；面板在 Peek 子页里复刻 nx-ft 的「左三槽位编辑器 + 右实时预览 + 风格切换 + 历史回滚」布局；',
    '画廊只读卡片元数据与链接（卡片显示「点击打开查看预览」），点开某张卡片才按需取它的 long-data 整张内容（全部风格）；文件链接风格用 `~/nx-sk/html-hub/` 下的原样流按相对路径预览。',
  );

  return {
    locator: `nx-sk html-hub get ${fieldArg} --json`,
    info,
  };
}
