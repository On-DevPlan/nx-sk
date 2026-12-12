# Intent: 用 Jev 决策模型 + 条目 desc 做目录树自递归定位

> **Date:** 2026-12-12
> **Topic:** jev-entry-routing
> **类型:** intent doc（常规意图）
> **版本:** v1

## 原始请求（用户原话）

> 我希望把他结合到我的nxsk里面  提出一个需求 进行快速检索到对应的条目,通过目录的自递归,发现合适的条目 每个条目添加对应的desc用作决策的依据?

## 轻微重写版（仅修错别字与口癖）

> 我希望把它结合到我的 nx-sk 里面，提出一个需求：进行快速检索到对应的条目，通过目录的自递归，发现合适的条目，每个条目添加对应的 desc 用作决策的依据？

## 背景与动机

nx-sk 现在的定位入口有三条，但都不是「按需求找条目」：

- `entry search`（`src/modules/entries/search.ts`）是**扁平关键字匹配**：把标题、tag、字段 key/label、非敏感字段值摊成一段文本做 `includes`。它不知道目录层级，也不会排序「哪个更合适」，只按 `updatedAt` 倒序。关键词对不上就搜不到，同义词、近义描述完全无解。
- `entry tree` / `entry context`（`src/modules/tree/service.ts`）能给出层级，但**由人/agent 自己读、自己判断**，没有「推荐去哪一条」的能力。
- `status`（`src/core/default-entry.ts`）只带默认条目这一支，最多 5 条，靠 desc 区分相近条目——它假定你已经站在正确的位置上。

结果是：条目一多，agent 就退化成「猜标题 → 读错条目 → 改错东西」。`desc` 这个字段本来就是为「给 agent / 人认条目」而生的（`src/core/db/repo.ts:134` 的注释、`entry list --missing-desc`），但至今只被用来**展示**，没有被用来**决策**。

同时，Jev 这类「System-1 决策模型」的形态正好对上这个缺口：输入一段情境 + 一组带标签的候选，输出「选哪个 + 概率」，不生成文字。目录树自递归 = 每一层问一次「需求落在哪个子条目（或就是当前这条、或都不合适）」，把一次全局模糊检索拆成若干次局部的、可校准的判断。

## 目标

- **G1 按需求定位条目**：给定一句自然语言需求，返回最合适的条目（1 条主推 + 若干备选），带定位所需的 id / 标题 / 路径。
- **G2 目录树自递归**：从根（或指定起点）逐层下钻，每层只在该层的候选里做选择；可以停在任意一层，也可以判定「这条就是答案」。
- **G3 以 desc 为决策依据**：候选的判别特征 = 标题 + desc + tag + 子条目数；desc 是主信号。
- **G4 可解释**：返回结果必须带「为什么选它」（每层的选择与概率、走过的路径），而不是一个黑盒 id。
- **G5 可降级**：没有 key、超时、模型报错、结果低置信时，退回现有的 `entry search`，命令不失败。
- **G6 与现有入口同源**：CLI 与 Web 面板走同一份 action（`actions[]` 同时声明 `cli` 与 `http`），不新增第二套业务逻辑。

## 约束与边界

- **数据出口**：README 把「交给第三方」列为三个不安全出口之一（`README.md:266`）。把 title + desc 发给托管 Jev 端点就是一次外发，desc 是自由文本，可能含真实个人信息。**默认必须关闭**，需显式开启，且开启时能看清「发出去的是什么」。
- **本机优先**：nx-sk 的既定承诺是「数据只在本机」（`README.md:108`）。任何联网能力都必须是可选插件式的，不能成为定位条目的必经路径。
- **不落明文密钥**：settings 是明文存的（`src/modules/settings/service.ts` 的 SCHEMA + db settings 行），Jev 的 API key **不能**放 settings，只能从环境变量读。
- **模块边界**：新能力只能落在 `src/modules/<id>/`，只允许依赖 `src/core/`、`src/shared/` 与 `../settings/service.js`；`core` 不得反向依赖 modules（`eslint.config.js` 的 `no-restricted-imports`）。
- **单文件行数**：新文件 600 行提醒 / 800 行报错 / 1000 行硬上限（`eslint-rules/line-budget.js`）。
- **不引依赖**：项目 dependencies 只有 React/antd/remark 一族，服务端零运行时依赖；网络调用用内置 `fetch`，不引 SDK。
- **不破坏现有语义**：`entry search` 的返回形状（`EntrySearchHit`）与 `status` 的提示词是 agent 已经在用的契约，改动只能新增字段，不能改名。

## 关键决策

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 决策模型放哪 | 新建独立模块 `src/modules/route/`，action 为 `entry route` | 模块间禁止互相 import；放进 entries 会让 `search.ts` 与决策逻辑耦合，且 entries 目录已有 10 个文件、最大 505 行 |
| 每层问什么 | Choice：该层的每个子条目 + 「就是当前这条」+ 「都不合适，停」 | 三选一的语义必须在同一个选项集里，否则「停」会被模型当成失败而强行选一个 |
| 递归方式 | 带预算的束搜索（beam），不是单路径贪心 | 单路径贪心在某一层选错就整条路径报废；束宽 3 能把「第二像」的分支留住，代价是调用数 ×3 |
| 依据字段 | 标题 + desc + tag + 子条目数 | desc 缺失时至少还有三个信号；子条目数是「像文件夹」的强提示 |
| desc 缺失怎么办 | 用回退信号，并在结果里标 `lowConfidence` + 列出缺 desc 的候选 | 不能因为没写 desc 就拒绝工作，但也不能假装有依据 |
| 密钥来源 | 环境变量（如 `NXSK_JEV_API_KEY`） | settings 明文、且会出现在 `setting get` / 面板 / bootstrap 里 |
| 外发控制 | 默认关；开启后 `--dry-run` 打印完整出站 payload | 让「发了什么」可审计，而不是信任一句说明 |
| 失败处理 | 任何异常 → 回落 `entry search`，结果里标 `fallback: true` + 原因 | 定位是高频前置动作，不能因为外部服务挂了就整条命令失败 |

## 待定问题

> **2026-12-12 补充：以下 1–4 已由用户拍板，答案见文末「已确认」。5 仍未解决。**

1. ~~**用云端还是本地模型**~~ → 已确认：托管 jevmodel.org（`/v1/systemone`）。
2. ~~**desc 是不是唯一外发内容**~~ → 已确认：标题 + desc + tag。
3. ~~**「都不合适」时怎么办**~~ → 已确认：在 choice 里给一个「都没有」选项；它被选中就是没有。
4. ~~**面板要不要入口**~~ → 已确认：要，作为「调试模式」的隐藏页（`tab: false`）。
5. **Jev 的确切 API 形状**：用户已提供 curl 示例（`POST https://jevmodel.org/v1/systemone`、Bearer 鉴权、`state` + `model` + `questions`、`choice`/`noul`/`score` 三类 question），与检索到的文档摘要一致；但原文页面在本次会话中全部抓取失败，**选项上限（20 vs 255）与 question 上限（8 vs 6 vs 20）在不同来源间冲突**，仍需真实接口的 400 报文确认。

## 已确认（2026-12-12 用户拍板）

| 决策点 | 结论 |
| --- | --- |
| 模型位置 | 托管 jevmodel.org；`baseUrl` 可配，key 走环境变量 `JEVMODEL_API_KEY` |
| SDK | 有官方 SDK 就用——但 jevmodel.org 本身没有品牌 SDK；TypeSafe 的 `@typesafe-ai/sdk` 可通过 `baseURL` 指向它。**首版仍用内置 `fetch`**（理由见设计稿 v2 的 D1） |
| 外发内容 | 标题 + desc + tag；不发字段 key/label、不发字段值、不发附件名 |
| 无匹配 | choice 里显式给 `NONE`（都没有）选项，被选中即视为这一支没有 |
| 面板入口 | 新增调试页：一个需求输入框 + 候选条目列表，登记为 `tab: false`（不进导航） |
| 安全 | 用户提供的明文 token 视为已泄露，需吊销重发；仓库内任何文件都不记录该值 |

