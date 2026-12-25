// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// tags 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 多值标签（tags 字段）\n\n> 存一组横切分类的字符串：客户、部署、论文、技能、城市。\n> 值归一成字符串数组；`maxItems` 可限制上限。**条目自己的说明**用 `desc`，不是 tags。\n\n## 一、值形状\n\n- 值是一个字符串数组（如 `[\"客户\",\"部署\"]`）。\n- 写入时字符串按 `,` `，` `、` `;` `；` 与空白分隔成多项，逐项 trim、去空；数组原样逐项转字符串。\n- 不去重、保序（重复项会照存）。\n- `maxItems` 配置上限时，超出的写入报错：`字段「字段名」最多 N 项，收到 M 项`。\n- 空数组 = 未填。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 多个自由标签（客户 / 部署 / 论文） | `tags`（本字段） |\n| 固定候选里选一个（状态 / 优先级） | `select` |\n| 一组带说明的条目（名称 + 链接…） | `entrylist`（`B02-结构清单`） |\n| 这一条自己的「一句话说明」 | 条目 `desc` 属性，不是字段 |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 标签 --type tags\nnx-sk entry update <条目> --set '标签=部署、Docker、上线' --dry-run\nnx-sk entry update <条目> --set '标签=[\"部署\",\"Docker\"]'\nnx-sk entry update <条目> --unset 标签          # 清空\n```\n\n- CLI 里用 `、` / `,` 分隔最省事；批量建议 `--data @file.json` 给数组。\n- 类型推断：一组非附件 id 的字符串数组会推断成 `tags`。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是字符串数组\nnx-sk entry get <条目>            # 文本渲染：顿号连接\n```\n\n## 五、面板\n\n- 控件是**一个文本输入框**（不是一个个 chip）：用 `、` 分隔，失焦/保存后归一成数组；placeholder 会提示 `maxItems`。\n- 在 `table` 里没有独立的 tags 列类型；表格列的值是标量。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 标签被拆成很多条 | 值里含逗号 / 空格（分隔符） | 单个标签内不要出现分隔符 |\n| 写入报「最多 N 项」 | 超过 `maxItems` | 精简到上限内或去掉 maxItems |\n| 重复标签都留着 | 不去重 | 自己先清重再写 |\n| 想按标签筛选条目 | tags 是字段值，不是条目属性 | 用条目级 `entry add --tags`（横切分类） |";
