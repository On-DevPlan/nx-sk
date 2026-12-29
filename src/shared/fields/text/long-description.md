# 单行文本（text 字段）

> 存「一个词 / 一行字符串」的通用标量：姓名、标题、编号、链接、型号、单行备注。
> 要换行与成段排版 → `textarea`；要标题 / 待办 / 图片的 Markdown → `md`。

## 一、值形状

- 值是一个字符串；**不解析 Markdown**，也没有换行排版语义（换行能存进去，但面板按单行呈现）。
- 空串 / 纯空白视为未填：写入归一成 `null`；非空字符串原样保存。
- 字段定义不需要类型特有选项（`options` / `columns` / `fields` 都不给）。

## 二、什么时候用

| 要存的东西 | 用 |
| --- | --- |
| 姓名 / 标题 / 编号 / 型号 / 链接（非凭据） | `text`（本字段） |
| 成段说明、备注、命令片段 | `textarea` |
| 带标题、粗体、待办、图片的正文 | `md`（`B03-图文`） |
| 密码 / token / 证件号 | `secret`（`B06-密文`）；键名像凭据时会自动建成 secret |
| 从固定候选里选一个 | `select` |

## 三、写入

```bash
nx-sk entry add-field <条目> --name 姓名 --type text
nx-sk entry update <条目> --set '姓名=张三' --dry-run
nx-sk entry update <条目> --data @values.json
nx-sk entry update <条目> --unset 姓名          # 清空
```

- 没登记过的键直接 `--set` 也能写：系统按值推断类型，纯字符串推断成 `text`。
- 类型推断**刻意不推 number**（18 位身份证号 / 长数字 ID 超 2^53 会丢精度），要数字参与计算才手动建 `number`。
- `text` 接受任何字符串，不做格式校验。

## 四、读取

```bash
nx-sk entry get <条目> --json          # values.<字段key> 是字符串或 null
nx-sk entry get <条目>                 # 文本渲染：字段名=值
nx-sk entry fields --json              # 先看台账：字段 key / 类型 / 标签
```

## 五、面板

- 文档视图按「属性名 + 行内值」排版（Notion 属性那套）；卡片视图里名字在左、值在右。
- 在 `table` 里 `text` 是列默认类型：可展示 / 可比较，不参与公式。

## 六、常见错

| 现象 | 原因 | 改法 |
| --- | --- | --- |
| 写进去的换行没显示 | text 按单行呈现 | 要换行改 `textarea` 或 `md` |
| 粘贴 Markdown 没渲染 | text 不解析 Markdown | 改 `md` 字段 |
| 长数字 ID 丢位 / 变科学计数 | 字段被建成了 number | 用 `text` 存编号 / 证件号 |
| 明明写了值却显示未填 | 值只有空白字符 | 写入非空字符串 |
