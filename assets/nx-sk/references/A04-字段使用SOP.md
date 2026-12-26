# A04 · 认识字段（先 `field describe` 再动手）

> 写入任何特殊字段之前读这篇。每个字段在代码层面自带**短描述 + 长描述 + 专属子命令**，
> 用 `nx-sk field describe <类型>` 一条命令就能拿到，不用背、也不用翻库——
> 「这个字段适合放什么、值长什么样、该敲哪条命令」都在里面。

## 一、什么时候先跑 describe

- 需求提到某种字段（表格 / 思维导图 / 数据库设计 / 可视化卡片 / SVG 演示库 / HTML 原型库…），
  但你不确定它适合放什么、值什么形状、有没有专用命令 → 先 `describe`。
- 要给条目加一种新类型的字段、或按某种业务场景写值 → 先 `describe` 看长描述与子命令。
- 只想知道「库里有哪几种字段」→ `nx-sk field list`（每种的定位短描述 + 整体架构）。

```bash
nx-sk field list                             # 全部字段类型 + 定位短描述（一段话）+ 字段系统总览
nx-sk field describe html-hub                # 短描述 + 长描述（分小节的完整手册）+ 专属子命令 + 三层落点
nx-sk field describe svg-hub --json          # 机器可读（type/short/long/subcommands/layers）
nx-sk field describe mindmap                 # 任意字段类型同理（标量字段也有完整手册）
```

`field describe <类型>` 的输出包含四块：

1. **短描述**：一段话定位（适合放什么、值什么形状、和相邻类型差在哪）——只扫 `field list` 也能挑对类型；
2. **专属子命令**：这个字段自己的 CLI（没有专属命令的类型会给通用读写口径）；
3. **长描述**：完整字段手册（值形状 / 什么时候用 / 写入 / 读取 / 面板 / 常见错；特殊字段是 B 序列对应篇，标量字段也一样分小节）——读完能直接动手；
4. **三层落点**：字段在面板 / 命令行里对应的实现位置（排查问题用）。

## 二、拿到描述之后的标准流程

```bash
# 1) 先看条目现有字段台账（别猜字段名）
nx-sk entry fields --entry <条目> --json

# 2) 还没有这种字段就建一个（类型名就是 describe 里的类型）
nx-sk entry block-add <条目> --name 演示区 --type html-hub

# 3) 按 describe 给的长描述与子命令写值
nx-sk html-hub add --entry <条目> --field 演示区 --demo login-btn --label 登录按钮 --style minimal --code-html @btn.html

# 4) 读回确认（独立命令优先用 describe 里列出的子命令）
nx-sk html-hub get --entry <条目> --field 演示区 --demo login-btn --style minimal --json

# 5) 没专属子命令的字段：通用读写
nx-sk entry update <条目> --set '备注=一段说明' --dry-run
nx-sk entry get <条目> --json
```

- 写命令都先 `--dry-run` 演练；长内容（HTML / SVG / JSON）写 `--data @file.json` 或 `--code-xxx @file`。
- 所有命令都显式带 `--entry` / `<条目>`（没有默认条目；先 `nx-sk entry fields --entry <条目>` 看现有字段）。
- 列表里看不出某个字段在条目里的情况时，`nx-sk entry get --json` 里的 `values` / `fieldTypes` 是权威。
- 字段描述与随包手册同源：`field describe` 的长描述就是 B 序列对应篇的正文，
  需要单独取全文时也可以 `nx-sk skill get nx-sk B18-SVG演示库`（B 序列按字段索引）。

## 三、常见的字段定位对照

| 想做的事 | 类型 | 先看 |
| --- | --- | --- |
| 每行列不同、要公式 / 统计 | `table` | `nx-sk field describe table` |
| 列固定、行变长的清单 | `entrylist` | `nx-sk field describe entrylist` |
| 多枚 SVG 演示 × 多套风格对比 | `svg-hub` | `nx-sk field describe svg-hub` |
| 多个 HTML 原型场景 × 多套风格对比 | `html-hub` | `nx-sk field describe html-hub` |
| 一张可交互的可视化卡片 | `visualize` | `nx-sk field describe visualize` |
| 导图 / 数据库设计画布 | `mindmap` / `dbdesign` | `nx-sk field describe mindmap` |

> 拿不准就用 `nx-sk field list` 挑短描述最贴近的那个，再 `describe` 它的长描述确认。
