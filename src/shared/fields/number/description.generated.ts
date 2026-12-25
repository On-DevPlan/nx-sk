// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// number 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# 数字（number 字段）\n\n> 存需要参与计算 / 排序 / 比较的标量：工时、数量、金额、评分、人数。\n> 值按 `number` 读写，**非数字输入会被当场拒绝**。\n\n## 一、值形状\n\n- 值是一个 JS number（整数或小数）；写入时按 `Number(String(raw).trim())` 强转。\n- 无法转成有限数字的输入（如「两小时」「约 3」）会报错：`字段「字段名」需要数字，收到 …`。\n- 空值（`--unset` / null）归一为未填。\n- 单位不写进值：放在字段名（「工时（小时）」）或表格列的 `unit` 里。\n\n## 二、什么时候用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 要合计 / 平均 / 排序 / 做公式的数 | `number`（本字段） |\n| 编号 / 电话 / 身份证号 / 卡号（不参与计算） | `text`（避免大数精度丢失与前导零丢失） |\n| 多行数值 + 公式 + 表尾统计 | `table` 的 number 列（`B01-表格`） |\n| 带单位的说明文字（「约 3 小时」） | `text` |\n\n## 三、写入\n\n```bash\nnx-sk entry add-field <条目> --name 工时 --type number\nnx-sk entry update <条目> --set '工时=3.5' --dry-run\nnx-sk entry update <条目> --set '工时=两小时'       # 会被拒绝：不是数字\nnx-sk entry update <条目> --unset 工时               # 清空\n```\n\n- 类型推断不会自动推成 number（长数字字符串会丢精度）；要用数字语义请显式 `--type number`。\n- 表格里的 number 列同样强转数字，并可用作公式变量。\n\n## 四、读取\n\n```bash\nnx-sk entry get <条目> --json     # values.<字段key> 是 number 或 null\nnx-sk entry table <条目> --field 任务表   # 表格里的数字列：带合计与公式现算值\n```\n\n## 五、面板\n\n- 文档视图是 `<input type=\"number\">`，行内显示。\n- 在 `table` 里是 number 列：可标 `total: \"sum\"` 之类的表尾统计，也能在公式里引用。\n\n## 六、常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 写入报「需要数字」 | 值里带了单位 / 中文 | 只写数字，单位放字段名或表列 `unit` |\n| 小数被当字符串存了 | 字段类型是 text | 显式建 `number` 字段 |\n| 金额 / 大 ID 精度不对 | 超过 2^53 的数被强转 | 用 `text` 存 ID；金额用小数时注意业务精度 |\n| 清不掉旧数值 | 写了空串（某些入口会转 0） | 用 `--unset` 或写 null |";
