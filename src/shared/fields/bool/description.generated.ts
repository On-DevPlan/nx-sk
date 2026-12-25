// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// bool 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 是/否（bool 字段）\n\n> 存开关型标量：是否、启用、已完成、已确认。值是布尔值，面板是勾选框。\n> 三态（未知 / 是 / 否）不要用 bool，改用 `select`。\n\n## 一、值形状\n\n- 值是一个布尔值 `true` / `false`；空值（`--unset` / null）归一为未填。\n- CLI / 写入文本时认：`是`、`true`、`1`、`yes`、`y` → true；`否`、`false`、`0`、`no`、`n` → false（大小写不敏感、首尾空白忽略）。\n- 其他输入（如「大概吧」）会报错：`字段「字段名」需要是/否，收到 …`。\n- 读出的文本渲染是「是 / 否」。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 就两个状态的开关 | `bool`（本字段） |\n| 三个及以上状态（待办 / 进行中 / 完成，或 未知） | `select` |\n| 要记「什么时候变成 true」 | 额外加一个 `date` 字段 |\n| 多行勾选清单 | `entrylist` 或 `table` 的 bool 列（`B01-表格`） |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 已启用 --type bool\nnx-sk entry update <条目> --set '已启用=是' --dry-run\nnx-sk entry update <条目> --set '已启用=false'\nnx-sk entry update <条目> --unset 已启用          # 清空\n```\n\n- 写入 true / false 这类文本也会自动推断成 `bool` 字段。\n- JSON 数据里请直接给布尔值（`{\"已启用\": true}`）。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是 true / false / null\nnx-sk entry get <条目>            # 文本渲染：是 / 否\n```\n\n## 五、面板\n\n- 文档视图是一个勾选框 + 「是 / 否」文字，行内显示；改动走草稿，点保存才落盘。\n- 在 `table` 里是勾选列（bool 类型），可参与公式（空格子按 `false`）。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 写入报「需要是/否」 | 给了无法识别的词 | 用 是/否/true/false/1/0 |\n| 想表达「没填 / 不知道」 | bool 只有两态 + 未填 | 要显式三态改用 `select` |\n| 写了字符串 `\"true\"` | 面板文本渲染会兜底成字符串 | 尽量写布尔值；读取时 `get --json` 看真实类型 |\n| 勾选后刷新又变回去 | 没保存 | 勾完点保存 |";
