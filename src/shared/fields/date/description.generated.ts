// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// date 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 日期（date 字段）\n\n> 存日历上的某一天：开始日期、到期日、出生日期、入职日期。\n> 值是 `YYYY-MM-DD` 形式的字符串；只记年月用 `month`。\n\n## 一、值形状\n\n- 值是一个字符串（如 `2026-12-25`）；面板控件是 `<input type=\"date\">`。\n- **顶层字段不校验格式**（历史数据接受 `2026/10/30` 这类写法）；严格的 `YYYY-MM-DD` 校验只在 `table` 的 date 列上生效。\n- 空串 / 纯空白视为未填（`null`）。\n- 要时间点（时分秒）不归本字段：用 `text` 存 ISO 时间串，或拆成 date + text。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 某一天（开始 / 到期 / 出生 / 入职） | `date`（本字段） |\n| 只记年月（账单月 / 账期 / 入职月） | `month` |\n| 时间段 | 两个 `date` 字段（开始 / 结束） |\n| 多行日期 + 合计 / 筛选 | `table` 的 date 列（`B01-表格`） |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 到期日 --type date\nnx-sk entry update <条目> --set '到期日=2026-12-31' --dry-run\nnx-sk entry update <条目> --unset 到期日          # 清空\n```\n\n- 建议统一写 `YYYY-MM-DD`（零填充）：面板的 date 控件、表格的 date 列、排序比较都按这个口径。\n- 顶层不拦 `2026/10/30` 这类写法，但排序与控件回显会不整齐——新写一律用连字符格式。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是 \"YYYY-MM-DD\" 字符串或 null\nnx-sk entry get <条目>            # 文本渲染：字段名=2026-12-31\n```\n\n## 五、面板\n\n- 文档视图是日期选择控件（`<input type=\"date\">`），行内显示。\n- 在 `table` 里是 date 列：写入按 `YYYY-MM-DD` 严格校验，可按日期排序。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 面板日期控件回显为空 | 历史值是 `2026/10/30` 不合法格式 | 改成 `2026-10-30` |\n| 只记年月却用了 date | 语义过细 | 改用 `month` |\n| 表格里写日期报错 | table 的 date 列严格校验格式 | 统一 `YYYY-MM-DD` |\n| 要记时间点（时分） | date 只到天 | 用 `text` 存带时间的字符串 |";
