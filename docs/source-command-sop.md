# source 命令任务 SOP（标准作业流程）

> 适用范围：把「建条目 / 建字段 / 改条目」的结构化命令放进某个条目的**原始资料袋**
> （`source` 字段），由人、面板或外部 AI 领取执行，并把结果回写到同一条命令上。
>
> 一句话：**命令是任务，source 是队列，历史是进度表。**

## 0. 概念与状态机

一条任务 = 原始资料袋里一条 `kind: 'task'` 的 item（通常是正文以 `nx-sk ` 开头的命令；老 `text` 数据读入时自动归一成 task）。
source 袋里只有两种区块：任务（task）与附件（file）——附件也记 ack，任务完成时携带的附件一起完成。

| 状态 | 含义 | 谁会产生它 |
| --- | --- | --- |
| `draft` 草稿 | 已入袋、还没提交领取 | `task add --status draft`、面板「退回草稿」 |
| `pending` 待领取 | 等待人或 AI 执行（默认队列） | 输入命令（回车 / `task add`） |
| `done` 已执行 | 已跑完并回写结果 | `task mark --status done`、面板「领取并执行」 |
| `failed` 执行失败 | 跑过但失败，原因在 `result` | 白名单拒绝 / 执行报错 / `task mark --status failed` |
| `deleted` 已删除 | **软删**：命令与结果仍留在袋里，历史可查 | 面板删除、`task mark --status deleted` |

合法转移（`shared/fields/source/command.ts` 是唯一判据）：

```
draft   → pending, deleted
pending → draft, done, failed, deleted
failed  → draft, pending, done, deleted
done    → pending, failed, deleted
deleted → draft, pending          （已删除不能直接变已执行：必须先重新领取）
```

三条不变量：

1. **原文不改（状态回写）**：`text` 一个字都不改；状态与结果写在 `status` / `result` /
   `executedAt` / `deletedAt` / `ackAt` 上。显式修改任务原文走 `task update` / 面板「编辑任务」，
   不是状态回写；已执行 / 失败 / 软删的任务改原文会回到待领取并清掉旧结果。
2. **入袋有回执（ack）**：输入即返回 `ack`（条目 / 字段 / 资料 id / 回写命令），
   命令条上记 `ackAt`——输入方隔多久回来都能定位。
3. **删除是软删**：从队列消失，但命令、结果、历史都还在。

## 1. 输入命令（拿到 ack）

```bash
# 人 / AI 都走这一条：输入 = 提交，状态待领取，返回 ack
nx-sk task add 项目甲 --command "entry add-field 项目甲 --name 项目名称 --type text"

# 先存草稿，稍后再提交
nx-sk task add 项目甲 --command "entry update 项目甲 --desc 新说明" --status draft

# 面板：source 字段第一层的输入框，回车入袋；下方短暂显示回执（资料 id + 待领取）
```

ack 的形状（CLI `--json` 的 `data.ack`）：

```json
{
  "received": true,
  "at": "2026-12-18T06:00:00.000Z",
  "entry": { "id": "e_xxx", "title": "项目甲", "desc": "一句话说明" },
  "field": { "key": "f_f468dff5ba349688", "label": "原始资料" },
  "item": { "id": "s_xxx", "status": "pending", "statusLabel": "待领取" },
  "locate": "entry:e_xxx/source:f_f468dff5ba349688/item:s_xxx",
  "mark": "nx-sk task mark e_xxx s_xxx --status done --result \"<结果>\""
}
```

## 1b. 修改任务原文（显式编辑）

```bash
nx-sk task update 项目甲 s_xxx --command "entry update 项目甲 --desc 新说明"
```

- 只改命令原文（补 `nx-sk ` 前缀）与标题；状态保留；
- 已执行 / 失败 / 软删的任务改成新命令 → 回到待领取（旧结果 / 执行时间清空）；
- 面板：资料袋 Peek → 选中任务 → 命令面板「编辑任务」→「保存修改」（保存即落盘，同源）。
- 主页面卡片与 Peek 左栏共用同一台任务输入窗口（正文内嵌胶囊附件 + 悬浮预览 + 自适应高度有上限）：回车即入袋一条待领取任务，可携带附件（胶囊在光标处插进正文，任务原文只取文字）；粘贴超过 300 行的长文本自动转成 `.txt` 附件并以胶囊插进正文；DSH 面板里卡片工具栏直接「交给 DSH」（DeepSeek 鲸鱼 logo 图标钮，不显示文字）。
- 资料袋清单的「移除」立刻落盘（旧的「文字」资料归一成任务草稿后可用它清理；移除附件会同步摘掉任务 `files` 里的引用）；软删（已删除）收进可展开的「已删除 N 条（可找回）」栏。
- 任务的「编辑任务」是 markdown 实时编辑器；任务完成联动它携带的附件完成。
- 输入框里打 `@` 可提及当前条目的 file 字段（胶囊显示 `@简历`）；任务原文存 `@[简历](nx-sk://field/<条目id>/<字段key>)`，
  领取任务（`task list` / `--prompt` / 面板任务面板 / 交给 DSH）时转成纯文本并携带该字段的短介绍
  （`@简历（file 字段 f_xxx，附件：张三-简历.pdf）`；空字段写「暂无附件」）。

## 2. 查队列（快速拿到还需要完成的命令）

```bash
nx-sk task list                       # 跨条目，默认只列待领取
nx-sk task list --status draft        # 只看草稿
nx-sk task list --status pending,failed
nx-sk task list --entry 项目甲         # 只看一个条目
nx-sk task list --prompt              # 输出可直接粘贴给 AI 的提示词
```

`--prompt` 的提示词包含每条任务的关键定位信息：

- 条目：标题 + **id**
- 字段：「原始资料」标签 + **key**
- 资料：**item id**
- 原命令：`nx-sk <command>`
- 回写命令：`nx-sk task mark <条目id> <资料id> --status done --result "<结果>"`

## 3. 领取并执行（人或 AI）

白名单只允许结构化命令（`shared/fields/source/command.ts`）：

```
entry add         建条目
entry add-field   建字段
entry update      改条目（描述 / 标题 / 标签 / 字段值）
```

白名单外、参数不全、有歧义 → **不执行**，把原因写进 `result` 并标 `failed`。
面板上的「领取并执行」与外部 AI 用 CLI 执行是**同一条链**，只是入口不同。

## 4. 回写状态与结果

```bash
# 成功
nx-sk task mark 项目甲 s_xxx --status done --result "已添加字段「项目名称」"
# 失败（写原因，便于下一轮修）
nx-sk task mark 项目甲 s_xxx --status failed --result "缺少 --name"
# 重做 / 重试 / 软删 / 找回
nx-sk task mark 项目甲 s_xxx --status pending
nx-sk task mark 项目甲 s_xxx --status draft
nx-sk task mark 项目甲 s_xxx --status deleted
nx-sk task mark 项目甲 s_xxx --status pending     # 从软删找回
```

`entry source-mark` 是同一个动作的旧名字，两个命令都能用。

## 5. 看历史与完成进度

```bash
nx-sk task history 项目甲
```

- 面板：打开资料袋（Peek）→ 右上角「历史」按钮 → 任务列表 + 完成进度条。
- 数据来源：**字段历史**（每次命令状态变化都是一版），服务端还原出
  每条任务的「入袋 → 状态变化 → 结果」事件链；`task history` 与面板读同一份。
- 进度分母 = 待领取 + 已执行 + 执行失败；草稿、已删除、硬移除不计入。

## 6. 自检清单

- [ ] 命令原文以 `nx-sk ` 开头、是白名单内的结构化命令？
- [ ] 入袋后拿到了 ack（有 `locate` 与 `mark`）？
- [ ] 执行完回写了 `status` 与 `result`（失败也要写原因）？
- [ ] 队列清空了吗：`nx-sk task list` 应为 0；草稿要么提交要么删掉？
- [ ] 进度对得上吗：`nx-sk task history <条目>` 的 done / pending / failed 之和 = 队列规模？
