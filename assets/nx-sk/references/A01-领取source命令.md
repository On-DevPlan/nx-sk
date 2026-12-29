# A01 · 领取 source 命令（存）

> 用户说「某个条目的 source 里有个任务」「把排队的命令处理一下」「领活」时读这篇。
> source 袋里只有两种区块：**任务**（`kind: task`，通常是 `nx-sk ` 开头的命令原文）与**附件**（`kind: file`）。
> 一句话：**先 `nx-sk field list` 初始化上下文 → 从 source 队列领取任务 → 显式带 source 所在的那个条目 →
> 回写状态与结果 → 所有内容结构化进条目字段。**

## 三条规矩

1. **作用域 = source 所在的条目（目录）**。这条命令作用在哪个条目，看它躺在哪条条目的
   source 袋里——不是别的条目，也不是根。之后每条命令都显式带这个条目 id（没有默认条目，
   省略 `<ref>` 会直接报「缺少条目定位」）。
2. **原文不改（状态回写）**。`text` 一个字都不改；状态、结果、执行时间写在 `status` / `result` / `executedAt` 上。
   要改任务原文走显式编辑 `nx-sk task update <条目> <资料id> --command "..."`（面板「编辑任务」同源）：
   已执行 / 失败 / 软删的任务会回到待领取并清掉旧结果。
3. **回写结果**。成功 `done`，失败 `failed` 并把原因写进 `--result`。
4. **领取后立刻回写，不留待领取**。命令执行完马上 `task mark --status done --result "产出：做了什么 / 落到哪些字段"`
   （失败 `--status failed --result "原因"`）；`task list` 不应还挂着待领取。
5. **所有内容都结构化进条目字段**。袋里都是草稿，source 是暂存区不是终点——任务正文 / 图片、附件优先转换成袋外字段
   （正文 / 图片 → `md` / `text`，**有现成的表格字段就用表格字段，不要用 md 表格**；文件 → `file`），整理完 `source update --mapped` 留痕。
6. **任务完成联动附件**。附件入袋同样记回执 `ackAt` 与状态（`pending` 已收下 / `done` 已完成）；任务携带附件（`files`）时，
   任务标 `done` 会把它携带的附件一起标 `done`，任务退回待领取 / 草稿时附件退回 `pending`。

## 一、找到待领取的任务（先初始化上下文）

```bash
nx-sk field list                         # 先看全部字段类型的短描述，初始化上下文（整理时才知道该转成哪种字段）
nx-sk task list                          # 跨条目列出全部待领取（默认只列 pending）
nx-sk task list --entry 代理              # 只看某个条目（id 或标题）
nx-sk task list --status pending,draft,failed   # 组合状态；all = 全部；--limit 调条数
nx-sk task list --prompt                 # 可直接粘给 AI 的提示词（带条目 / 字段 / item id / 回写命令）
nx-sk task list --json                   # 结构化：entryId / item id / locate / mark / open

# 单条目视角：列 source 袋里的命令（缺省全部状态，--status pending 只看待领取）
nx-sk entry source <条目> --status pending
```

每条任务都带定位信息：**条目 id + 标题、原始资料字段 key、资料 item id**；
`--json` 里的 `locate` 形如 `entry:e_xxx/source:f_xxx/item:s_xxx`，`mark` 是现成的回写命令。
任务输入时可以用 `@` 提及当前条目的 file 字段（落盘为 `@[标签](nx-sk://field/<条目id>/<字段key>)`）；
`task list`（含 `--json` / `--prompt`）领取时会把它们转成带短介绍的纯文本
（`@标签（file 字段 <字段key>，附件：a.pdf、b.pdf）`；空字段写「暂无附件」），直接照纯文本理解即可。
面板同源：source 字段第一层输入框回车即入袋（显示 `[命令·待领取]`），资料袋里点「领取并执行」。

## 二、作用域：显式带 source 所在条目

```bash
nx-sk status                                   # 库概览：确认条目 id / desc
nx-sk task list --entry e_xxx --json           # 只看这个条目的待领取命令
```

- 之后 `entry get` / `entry update` / `entry add-field` / `source get/add/update` 等命令**都显式带条目**
  （id 或全库唯一标题）。
- 没有默认条目——省略 `<ref>` 会直接报「缺少条目定位」，不会猜一个条目替你改。
- 字段怎么转、该建哪种字段：先 `nx-sk field list` 初始化上下文（看短描述），再 `nx-sk field describe <类型>`
  拿长描述与专属子命令（见 `A04-字段使用SOP`）。

## 三、执行命令

```bash
# 命令原文去掉 `nx-sk ` 前缀，就是一条 nx-sk CLI：
nx-sk entry add-field 代理 --name 订阅链接 --type secret
```

- **白名单**（面板「领取并执行」只认这三类结构化命令）：`entry add` / `entry add-field` / `entry update`。
- **白名单外**（自由文本任务，如「把这个订阅存起来」）：按原文的意思**在 source 所在条目上执行**——
  该建字段就 `entry add-field`，该写值就 `entry update --data`；**默认不新建条目**，除非原文明确要求。
- 参数不全 / 有歧义 → **不执行**，把原因写进 `--result` 并标 `failed`，不要猜。
- 写之前先 `--dry-run`；敏感值走 `secret` 字段（见 `B06-密文`），别回写进 source 袋（袋是明文）。
- 不同结构的写命令模板见 `A03-命令案例模板`。

## 四、回写状态与结果

```bash
nx-sk task mark <条目id> <资料id> --status done --result "已把订阅存入本条目：订阅链接（密文）+ 配置文件附件"
nx-sk task mark <条目id> <资料id> --status failed --result "缺少 --name"
```

`entry source-mark` 是同一个动作的旧名，`task mark` 是别名，两个都能用（`--dry-run` 可先试）。
`--result` 写人话：做了什么、落在哪些字段 / 附件——下一个人读回这条就知道现状。

### 状态机

| 状态 | 含义 |
| --- | --- |
| `draft` 草稿 | 已入袋、还没提交领取 |
| `pending` 待领取 | 等待人或 AI 执行（默认队列） |
| `done` 已执行 | 已跑完并回写结果 |
| `failed` 执行失败 | 跑过但失败，原因在 `result` |
| `deleted` 已删除 | 软删：命令与结果仍留在袋里，历史可查 |

```
draft   → pending, deleted
pending → draft, done, failed, deleted
failed  → draft, pending, done, deleted
done    → pending, failed, deleted
deleted → draft, pending        （已删除不能直接变已执行，必须先重新领取）
```

```bash
nx-sk task mark <条目id> <资料id> --status pending     # 重做 / 从软删找回
nx-sk task mark <条目id> <资料id> --status deleted     # 软删
nx-sk task history <条目>                               # 任务历史 + 完成进度
```

进度分母 = 待领取 + 已执行 + 执行失败；草稿、已删除、硬移除不计入。

## 五、留痕：这条 source 整理到了哪里

袋里的普通资料优先转换成**袋外字段**（条目里的其他结构化字段，没有就 `entry add-field` 新建）：

| 袋里的资料 | 优先转换成 |
| --- | --- |
| 任务正文 / 图片（`kind:task`，含 `![说明](f_xxx)` 内嵌图） | `md`（图文，正文与图片引用原样搬）或 `text` / `textarea`；有现成的表格字段就用表格字段 |
| 文件（`kind:file`） | `file`（直接写袋里已有 `fileId`，不用重新 `file add`） |

写完字段后回来记 `mapped`（袋里原件保留不删）：

```bash
nx-sk source update <条目> --id <资料id> --mapped <字段key1>,<字段key2>
nx-sk source update <条目> --id <资料id> --note "已整理：订阅链接 / 订阅信息 / 订阅配置文件"
```

`mapped` 记在 source 这一侧（哪些字段是从这条整理出来的），与字段值互相指认；
想查「还有哪些没整理」就 `nx-sk source get <条目> --json` 看每个 item 有没有 `mapped`。

字段 → source 的回写（字段值来自别处时留出处）：

```bash
nx-sk source add <条目> --text "14611" --name "VPN 账号（邮件）" --mapped <字段key> --note "整理自该字段"
```

敏感值不要回写进袋（袋是明文）：密码 / token 留在密文字段，袋里只记「见〈某字段〉」。

## 六、投递一条命令（入袋）

```bash
nx-sk task add <条目> --command "entry add-field <条目> --name 到期日 --type date"
nx-sk task add <条目> --command "entry update <条目> --desc 新说明" --status draft
nx-sk task add <条目> --command "整理成绩单" --file "D:\扫描\成绩单.pdf"   # 携带附件：附件也成为附件条目（记 ack）
```

`task add` 自动补 `nx-sk ` 前缀，返回 ack（条目 / 字段 / 资料 id / `locate` / `mark` / `files`）。
面板 source 第一层输入框回车即入袋，下方短暂显示「已入袋 · 待领取 · 任务 资料 id · 携带附件 N 个」。
附件直接入袋（`source add --file`）也返回 ack（附件记录带 `ackAt` 与状态 `pending`）。

## 七、常见错

| 现象 | 原因 | 改法 |
| --- | --- | --- |
| `task list` 是空的 | 默认只列 `pending` | `--status draft,failed` 或 `--status all` |
| 省略 `<ref>` 报「缺少条目定位」 | 没有默认条目，命令必须显式带条目 | 在每条命令里写清条目 id（id 或全库唯一标题） |
| 面板「领取并执行」标失败 | 命令不在白名单 / 参数不全 / 有歧义 | 按 `result` 的原因补命令；或人工做完后 `task mark --status done` |
| 原文被改了 | 改了 `text` | 原文不改；结果写 `--result`，要改内容就删掉重加 |
| 进度分母对不上 | 把草稿 / 软删算进来了 | 分母只算 待领取 + 已执行 + 执行失败 |
| `task list` 一直挂着待领取 | 领了没回写 / 没写 `--result` | 做完立刻 `task mark <条目id> <资料id> --status done --result "产出：…"` |
| 袋里的资料一直没动 | 没转换成袋外字段 | 任务正文/图片→`md` / 表格字段，文件→`file`；写完 `source update --mapped` |
