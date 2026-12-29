# 单选（select 字段）

> 从固定候选里选一个的字符串标量：状态、优先级、分类、币种。
> 关键口径：`options` 是**候选不是白名单**——不在候选里的真实值也允许写入、也能显示出来。

## 一、值形状

- 值是一个字符串（或空）；`options` 是字符串数组，写在字段定义里。
- `options` 只是面板下拉的候选：手写 / 导入的真实值不在候选里也能写入（面板会把它标成「（当前值，不在候选里）」）。
- 空串 / 纯空白视为未填（`null`）。
- 与 `table` 的 select 列不同：表列会校验「下拉值必须在 options 里」，顶层 select 字段**不校验**。

## 二、什么时候用

| 要存的东西 | 用 |
| --- | --- |
| 固定候选里选一个（状态 / 优先级 / 分类） | `select`（本字段） |
| 可以多选 / 自由打标签 | `tags` |
| 要让「候选之外的值被拒绝」 | `table` 的 select 列（`B01-表格`） |
| 是/否开关 | `bool` |

## 三、写入

```bash
nx-sk entry add-field <条目> --name 优先级 --type select     # 先建字段
nx-sk entry block-add <条目> --name 优先级2 --type select --options '["高","中","低"]'   # 显式建并带候选
nx-sk entry update <条目> --set '优先级=高' --dry-run
nx-sk entry update <条目> --set '优先级=特急'      # 允许：options 不是白名单
nx-sk entry update <条目> --unset 优先级           # 清空
```

`--options` 接受 JSON 数组（`entry block-add` 或面板字段属性里填）；`entry add-field` 只建字段，候选随后在面板补。

## 四、读取

```bash
nx-sk entry get <条目> --json     # values.<字段key> 是字符串或 null
nx-sk entry fields --json         # 看字段定义里的 options
```

## 五、面板

- 下拉框：第一项「（未填写）」，之后是 `options`；当前值不在候选里时追加一项「值（当前值，不在候选里）」。
- 没有「其他…」输入框：要写候选外的值，直接走 CLI `--set` 或 `--data`。

## 六、常见错

| 现象 | 原因 | 改法 |
| --- | --- | --- |
| 写了个候选外的值没报错 | 设计如此：options 是候选不是白名单 | 要强校验就用 table 的 select 列 |
| 面板下拉里找不到自己写的值 | 值不在 options 里，但会以「当前值」一项露出 | 补进 options，或保留现状 |
| 想多选却建成了 select | 类型选错 | 改用 `tags` |
| 下拉是空的 | 字段没配 `options` | 在字段属性里补候选，或改回 `text` |
