// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// month 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 月份（month 字段）\n\n> 存只到「年 + 月」的标量：账单月、账期、入职月、统计月份。\n> 值是 `YYYY-MM` 形式的字符串；要具体到某一天用 `date`。\n\n## 一、值形状\n\n- 值是一个字符串（如 `2026-12`）；面板控件是 `<input type=\"month\">`。\n- 顶层字段**不校验格式**（与 `date` 同一口径）；严格格式只在 `table` 的 month 列上生效。\n- 空串 / 纯空白视为未填（`null`）。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 只记年月（账单月 / 账期 / 入职月） | `month`（本字段） |\n| 具体某一天 | `date` |\n| 一段时间（起止月份） | 两个 `month` 字段 |\n| 多行月份 + 金额 / 合计 | `table` 的 month 列（`B01-表格`） |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 账单月 --type month\nnx-sk entry update <条目> --set '账单月=2026-12' --dry-run\nnx-sk entry update <条目> --unset 账单月          # 清空\n```\n\n统一写 `YYYY-MM`（月份零填充：`2026-06` 而不是 `2026-6`），面板控件与表格列都按这个口径。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是 \"YYYY-MM\" 字符串或 null\nnx-sk entry get <条目>            # 文本渲染：字段名=2026-12\n```\n\n## 五、面板\n\n- 文档视图是月份选择控件（`<input type=\"month\">`），行内显示。\n- 在 `table` 里是 month 列：严格 `YYYY-MM` 校验，可按月份排序。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 面板月份控件回显为空 | 历史值写了 `2026/12` 或 `2026-12-01` | 改成 `2026-12` |\n| 要记具体某天却用了 month | 语义过粗 | 改用 `date` |\n| 表格里写月份报错 | table 的 month 列严格校验格式 | 统一 `YYYY-MM` |\n| 填了 `202612` | 缺少连字符 | 写成 `2026-12` |";
