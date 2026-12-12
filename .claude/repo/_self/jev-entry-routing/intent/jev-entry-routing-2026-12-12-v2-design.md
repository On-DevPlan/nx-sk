# Intent: 用 Jev 决策模型 + 条目 desc 做目录树自递归定位（设计稿 v2）

> **Date:** 2026-12-12
> **Topic:** jev-entry-routing
> **类型:** intent doc（预测设计）
> **版本:** v2（相对 v1：① API schema 从「未核实」升级为「用户提供的 curl + 检索到的文档」；② 后端从「三选一待定」定为 jevmodel.org 托管；③ 每层调用改为**多问题批处理**，调用数从 深度×束宽 降到 ≈深度；④ 新增面板调试页；⑤ 新增 choice 20 选项上限带来的预筛；⑥ 停止规则改为「显式 都没有 选项」）
> **状态:** 候选
> **核心问题:** 怎么把「按一句需求找条目」拆成目录树上逐层的可校准选择，并在不擅自外发隐私的前提下可降级

## 原始请求（用户原话）

> 我希望把他结合到我的nxsk里面  提出一个需求 进行快速检索到对应的条目,通过目录的自递归,发现合适的条目 每个条目添加对应的desc用作决策的依据?

### 后续轮次的补充请求（逐字）

> [原文此处含一个明文 API token，已按「密钥绝不落盘」规则替换为 `sk-<REDACTED>`]  这个是jev的token ,curl https://jevmodel.org/v1/systemone \   -H "Authorization: Bearer $JEVMODEL_API_KEY" \   -H "Content-Type: application/json" \   -d '{   "state": "从昨天开始，我们控制台的每次 CSV 导出都中途失败。我已经重试了三次，还是拿不到完整报表。今天下午我们要做客户评审。能不能帮忙在评审前把导出修好？",   "model": "jev-latest",   "questions": {     "team": {       "type": "choice",       "instructions": "这张工单应该由哪个团队处理？",       "criteria": {         "账单": "发票、付款、订阅或退款。",         "技术": "报错或产品功能无法正常工作。",         "账户": "登录、访问权限或账户设置。"       }     },     "today": {       "type": "noul",       "instructions": "这条消息描述的问题是否需要今天处理？",       "criteria": {         "true": "有今天的截止日期或业务影响。",         "false": "可以排进正常队列。"       }     },     "frustration": {       "type": "score",       "instructions": "客户听起来有多不满？",       "criteria": [         "平静",         "不满但礼貌",         "非常不满"       ]     },     "churn": {       "type": "noul",       "instructions": "客户是否威胁要取消服务或转投竞争对手？",       "criteria": {         "true": "提到取消或换用别家。",         "false": "只是想把问题解决。"       }     }   } }'  这是给的案例,当然我还是希望如果有jev的官方sdk 就使用sdk 然后配置域名和key即可

> 如果允许外发，发出去的内容范围？ → **标题 + desc + tag**

> 当所有分支都判「都不合适」时，返回什么？ → **在jev的判断里面给一个选择 都没有就行 , 然后如果jev选择不存在 就不存在呗**

> 面板要不要入口？ → **添加一个搜索框 输入需求的文本 然后给出候选条目 作为一个面板的调试模式存在**

> ⚠️ **安全事件记录**：上面第一条补充请求里含一个明文 API token。本设计稿**不记录该值**，也不写入任何文件。该 token 应视为已泄露，需吊销重发；实现只从环境变量 `JEVMODEL_API_KEY` 读取。

## 轻微重写版（仅修错别字与口癖）

> 这个是 Jev 的 token。curl https://jevmodel.org/v1/systemone -H "Authorization: Bearer $JEVMODEL_API_KEY" -H "Content-Type: application/json" -d '{...}'。这是给的案例，当然我还是希望如果有 Jev 的官方 SDK 就使用 SDK，然后配置域名和 key 即可。
>
> 如果允许外发，发出去的内容范围：标题 + desc + tag。
>
> 当所有分支都判「都不合适」时返回什么：在 Jev 的判断里面给一个「都没有」的选项就行，然后如果 Jev 选择不存在，就不存在呗。
>
> 面板要不要入口：添加一个搜索框，输入需求的文本，然后给出候选条目，作为一个面板的调试模式存在。

## 本版要验证的假设

1. **H1**：把「全局模糊检索」拆成「逐层 N 选 1」之后，每一层的候选集足够小，判断难度显著低于一次看全库。
2. **H2**：`desc` 作为主判别信号，在「条目名相近但用途不同」的场景下，比标题关键词匹配准确率高。
3. **H3（本版修正）**：`state` 在所有 question 之间共享，而一次请求可带最多 8 个 question——**同一层的多个分支可以合并成一次调用**，调用数 ≈ 树深度，而不是 深度 × 束宽。
4. **H4**：外发默认关闭 + 本地启发式降级，不会让这个能力在「不想联网」的用户那里变成死功能。
5. **H5（本版新增）**：`choice` 的 20 个选项上限，配合「都没有」哨兵，足以覆盖真实目录树的扇出——超过 19 个子条目的节点需要预筛，但这类节点在个人库里应属极少数。

## 一、设计原则

| # | 原则 | 体现 |
| --- | --- | --- |
| 1 | 决策与传输分离 | `router` 只负责「该问什么、怎么走」，`judge` 只负责「问一次，拿回概率」。换模型 = 换一个 judge 实现 |
| 2 | 候选必须自解释 | 发给模型的每个候选都带 `title / desc / tags / childCount`，模型不需要额外查库 |
| 3 | 停与选同级 | 「就是这条」和「都没有」都是 choice 的**选项**，不是异常分支 |
| 4 | 预算优先 | 递归有硬预算（层数 / 调用数 / 耗时），超预算立即返回当前最优 + `truncated` |
| 5 | 永远有退路 | 任何 judge 失败 → 回落 `entry search`，结果形状不变，只多一个 `fallback` 字段 |
| 6 | 出站可审计 | `--dry-run` 打印完整出站 payload；开启外发需要显式设置 |
| 7 | 能力只写在 action 里 | 新模块 `route` 的 `actions[]` 同时声明 `cli` 与 `http`，面板复用同一个 action |
| 8 | 密钥不进仓库、不进 store | 只读环境变量 `JEVMODEL_API_KEY`；settings 里只放「开不开 / 用哪个后端 / 域名」 |

## 二、模块拆分

```
src/modules/route/
├── index.ts        # action 声明：entry route（cli + http）
├── service.ts      # 门面：re-export，保持导出名集合稳定
├── router.ts       # 目录树自递归（分层束搜索）+ 预算控制 + 结果组装
├── judge.ts        # 决策模型适配层：选 backend，统一成 judge.ask(branches) → 每支的概率表
├── backends/
│   ├── jev.ts      # jevmodel.org /v1/systemone（fetch，schema 见 §五）
│   ├── heuristic.ts# 无网络兜底：desc/title/tag 关键词打分
│   └── index.ts    # backend 工厂
└── prompt.ts       # 候选 → questions 的序列化（唯一实现，dry-run 打印的就是它）

src/web/frontend/pages/route/
└── index.tsx       # 面板调试页：一个输入框 + 候选列表（tab: false，不进导航）
```

**为什么是独立模块而不是塞进 `entries/`**：

- `eslint.config.js:49` 的 `SIBLING_MODULES` 从 `src/modules/` 目录派生，模块之间禁止互相 import。`route` 只读 `core/tree.ts` 与 `core/store.ts`，合法。
- `entries/` 已有 10 个文件（`crud.ts` 454 行、`index.ts` 505 行），再塞递归搜索引擎会顶到 600 行提醒线。
- 读「外发开关 / 后端 / 域名」走 `../settings/service.js`，是唯一豁免的基础模块。

**前端**：`pages/route/` 必须在 `src/web/frontend/route/registry.ts` 登记（`tab: false`，不进导航），且 component 写成**字面量** `lazy(() => import('../pages/route/index.tsx'))`——`tests/unit/consistency.test.mjs` 会断言这两点，以及视图目录与 `VIEWS` 一一对应。

## 三、数据流（关键场景）

### 场景 A：`nx-sk entry route "上次那个部署用的 docker compose 放哪了"`

```
CLI/HTTP
  → applySpec（flags: q, from, backend, max-depth, beam, min-prob, max-calls, dry-run）
  → route.service.routeEntry(ctx)
      1. loadStore()                      # core/store.ts
      2. 从 from（缺省根）取起始节点，构建第一层候选
      3. router.walk(store, opts, judge)
           每一层：
             branches = 当前束里的节点（≤ beam）
             每个 branch → 一个 question（choice：子条目 + SELF + NONE）
             ★ 把 ≤8 个 question 合并成一次 /v1/systemone 调用
             解析每支的 probabilities
             命中判定 / 剪枝 / 下一层束
           → hits 按路径累计概率排序
      4. 组装结果：hits[]（id/title/path/desc/score/steps）+ cost + lowConfidence
  → render（CLI 文本） / JSON（--json 或 HTTP）
```

### 场景 B：`routeBackend = 'off'`（默认）

```
直接抛 badInput，提示怎么开：
  nx-sk setting set --set routeBackend=jev
  export JEVMODEL_API_KEY=...            # Windows: $env:JEVMODEL_API_KEY="..."
不静默降级——用户敲了这条命令，就该知道它为什么不能用。
```

### 场景 C：`routeBackend = 'heuristic'`

```
不构造任何出站请求 → 用 desc/title/tag 与 q 的词重叠打分，跑同一套 router
结果 backend: 'heuristic'，停止规则换成 top1-top2 ≥ margin（见 D4）
```

### 场景 D：judge 抛错 / 超时 / 402

```
router 捕获 → 中止递归 → 用已走到的当前最优做 hits
  → 再跑一次 entry search(q) 合并
  → fallback: { reason: 'timeout' | 'http-402' | 'bad-shape', searchTotal }
```

## 四、关键决策（含选型说明）

### D1 · 直接 `fetch`，不引 SDK

**结论**：不引入 `@typesafe-ai/sdk`，用内置 `fetch` 直接打 `POST {baseUrl}/v1/systemone`。

**理由**：

1. **jevmodel.org 没有自己的官方 SDK**。文档只提供原始 HTTP API（`POST /v1/systemone`、`POST /mcp`）与一个 Agent Skill 文件；检索结果里没有任何 `jevmodel.org` 品牌的 npm 包。
2. **TypeSafe 官方 SDK（`@typesafe-ai/sdk` v0.7.0）理论上可以指向 jevmodel.org**：它把 `/v1/systemone` 拼在 `baseURL` 后面，所以 `new TypeSafeClient({ baseURL: 'https://jevmodel.org' })` 会打到正确的端点。但：
   - 它要求 **Node 22+**（项目 `engines` 是 `>=22.13.0`，勉强满足），
   - 它默认开 **zstd 压缩**（body ≥ 1KiB，Node ≥ 22.15），
   - 默认 `retry.maxRetries = 4`——**会在 402 余额不足时也重试**，语义不对，
   - 项目服务端目前是**零运行时依赖**，引一个 SDK 会打破这条（`package.json` 的 `dependencies` 只有前端 React/antd 一族）。
3. 我们只需要一个端点、一种请求形状、一个概率表——封装成本远低于依赖成本。

**备选**：`@typesafe-ai/sdk` + `baseURL`。**如果后续要接 TypeSafe 官方 API 或需要它的重试/压缩能力，这是首选**；届时把它塞进 `backends/jev-sdk.ts`，`Judge` 接口不变。

**baseUrl 配置**：设置项 `routeBaseUrl`，默认 `https://jevmodel.org`；也允许 `NXSK_JEV_BASE_URL` 覆盖（方便指向自建代理/网关）。

### D2 · 每层三个角色：候选 + `SELF` + `NONE`

**结论**：每个 branch 的 question 是一个 `choice`，criteria 的 key 是：

| key | 含义 |
| --- | --- |
| `<entry id>`（`e_xxx`） | 该子条目 |
| `SELF` | 当前这条就是答案 |
| `NONE` | 这一支都不合适，别再往下走 |

**理由**：

- Jev 的 `choice` 被第三方审计指出「无信息时给 0.83–0.93 的过度自信」（`zenodo.org/records/23179064`）。候选集里只有真候选时，模型**必须**选一个，再低的匹配度也会被压成高概率。显式给 `NONE` 才有机会让「都不合适」拿到概率质量。
- 用户明确要求「给一个都没有的选项」，与这条独立得出同一结论。

**`NONE` 与 `SELF` 的语义分工**：`SELF` = 「答案就是当前节点，别再往下」，`NONE` = 「这一支没有答案，换一支」。两者都终止该分支的展开，但结果不同——`SELF` 进 hits，`NONE` **只记一笔「这里没找到」，不产出任何 hit，也不建议祖先**（用户原话：「如果 jev 选择不存在 就不存在呗」）。

**代价**：`NONE` 可能被滥用（模型偷懒就选它）。缓解：`NONE` 与候选一起参与阈值判定，且 `NONE` 概率高时结果里如实写「这一支没有匹配」——**不自动补一个「最近的祖先」当安慰奖**，那会让「没找到」看起来像「找到了个近似的」。

### D3 · 分层束搜索（beam），且同一层合并成一次调用

**结论**：束宽默认 3，`--beam` 可调（1–8）；**同一层的所有 branch 合成一次请求的多个 question**。

**理由**：

- 目录树里存在「名字很像但用途不同」的兄弟（例如「部署」下同时有 `docker` 和 `k8s`）。单路径贪心在父层选错一次，后面全在错误的子树里做无用功。束宽 3 把「第二像」的分支留住。
- **`state` 在一次请求里共享**：请求体是 `{state, model, questions}`，`state` 只有一个字段。所以 8 个 question 共用同一份 `state`，**请求数**降到 ≈ 树深度（而不是 深度 × 束宽），这是本版相对 v1 最重要的修正。
- **但 token 成本不随之降到 1×**：每个 question 的 `instructions` + `criteria` 文本仍然是被计费的输入，`usage.input_tokens` 会随 question 数与候选描述总量增长。具体系数需实测，不能假设「8 个分支的边际成本接近零」。

**预算**（默认值，全部可调）：

| 预算 | 默认 | 作用 |
| --- | --- | --- |
| `max-depth` | 8 | 硬性层数上限，防环（`core/tree.ts` 的 `buildTree` 已有 64 层防护，这里更保守） |
| `beam` | 3 | 每层保留的分支数（同时也是单次请求的 question 数上限，见下） |
| `max-calls` | 8 | 单次 route 的请求数上限（≈ 层数）；超了立刻返回当前最优 |
| `min-prob` | 0.6 | 某候选概率 ≥ 此值 → 该分支判定为命中，不再展开 |
| `timeout` | 8000ms | 单次请求超时（SDK 默认 10s，我们自己设更短的） |
| `desc-max` | 120 字符 | 写进 `criteria` 的 desc 截断长度（见下） |

**⚠️ 单请求体积**：一次请求最多 `8 question × 20 option = 160` 条候选描述，每条 = 标题 + desc + tag + 子条目数。`questions` 的体积上限文档没有说明，长 desc 会把单次请求撑大、变贵。因此 `prompt.ts` 必须截断：desc 超过 `desc-max`（默认 120 字符）就截断并加 `…`。这一条与 D5 的选项上限、D3 的 question 上限一起，构成「单次请求体积」的三道闸。

**⚠️ `beam` 与 question 数上限的耦合**：单次请求最多 **8 个 question**（jevmodel.org 文档），而一个 question 对应一个 branch。所以 `beam ≤ 8` 是硬约束，且 `beam × 层` 不能超过 `max-calls`。两个数字在 flag 校验里互相夹住。

### D4 · 提前停止：概率够高就剪枝（概率型 / 分数型两套规则）

**结论**：

- `probability` 型后端（jev）：某候选 `p ≥ min-prob` → 该分支判定为命中，不再展开。
- `score` 型后端（heuristic）：关键词重叠**不是校准概率**，`min-prob` 对它没有意义。它的停止规则是 `top1 - top2 ≥ margin`（默认 0.25），否则继续展开到 `max-depth`。

**理由**：H3。目录树通常「上面宽、下面窄」，真正的命中往往在 2–3 层内就出现高概率。没有提前停止时调用数 ≈ 深度 × 束宽；有了它常见路径 ≈ 深度。

**风险**：`min-prob` 设太低会把「大概像」当成「就是它」。默认 0.6 偏保守，需要实测校准；结果里始终带概率，让人能看出「0.62 命中」和「0.97 命中」的区别。

**接口后果**：`Judge` 必须声明 `kind: 'probability' | 'score'`，由 `router` 选对应规则——不要用一个阈值套两种语义。

### D5 · 候选超过 19 个时先预筛

**结论**：一个节点的子条目数 > `19`（= 20 选项 − `SELF` − `NONE`）时，先按「标题/desc/tag 与 q 的词重叠」取 top 19 再交给 Jev。

**理由**：jevmodel.org 文档写 `choice` 要求 **2–20 个 option keys**；`jevwiki.ai` 的 OpenAPI 写 `maxProperties: 255`；`jev-api.org` 说 `/v1/systemone` 支持 255 而 `/api/v1/decisions` 只有 8。**这些来源互相矛盾**。取最保守的 20，并在实现里把上限做成常量 `MAX_CHOICE_OPTIONS`，等真实接口返回 400 时只需改一个数字。

**代价**：预筛会把「关键词对不上但语义匹配」的子条目排除掉。这是 20 上限下无法避免的取舍；预筛只在大扇出节点触发，且结果里标 `prefiltered: {dropped: N}` 让人知道漏了东西。

### D6 · desc 缺失时的回退信号 + 显式低置信

**结论**：候选的 `criteria` 描述按此顺序拼：

```
标题 —— (desc || '（未写说明）') #tag1 #tag2 · N 个子条目
```

结果里额外返回：

- `lowConfidence: true` —— 命中链路上任意一层有候选缺 desc
- `missingDesc: [{id, title}]` —— 沿途遇到的缺 desc 候选（让人知道该补哪几条）

**理由**：`desc` 默认空串（`src/core/store-shape.ts:142`、`src/core/db/repo.ts:135`）。已有的 `entry list --missing-desc`（`src/modules/entries/crud.ts:56`）说明「没写 desc」是已知的普遍状态。不能因为缺 desc 就拒绝工作，但也不能假装依据充分。

**前置动作（不写进 route，写进文档）**：跑一次 `nx-sk entry list --missing-desc --json` 看覆盖率。**本次设计没有在真实库上跑这条命令**——真实 store 含个人信息，不拉进对话。

### D7 · 密钥只从环境变量读

**结论**：`JEVMODEL_API_KEY`（与用户 curl 示例里的变量名一致）；`NXSK_JEV_BASE_URL` 可选覆盖域名。

**理由**：settings 是明文存的（`src/modules/settings/service.ts` 的 `SCHEMA` + db 的 settings 行），且会出现在 `setting get`、`/api/bootstrap`、面板设置页。把 token 放进去等于把它渲染到界面上和 bootstrap 响应里。

**注意**：`/api/bootstrap` 会把 settings 全量下发到浏览器。**`routeBackend` / `routeBaseUrl` 可以进 settings，token 绝对不行**；面板调试页调 `/api/entries/route`，密钥始终留在服务端进程里。

**备选**：复用现有 `key *` 命令（`src/modules/entries/ledger.ts`）的密文存储。**这是更好的长期方案**，但需要 `route` 依赖 `entries` 模块（被 eslint 禁止）。折中：先读环境变量，等 `core/` 出一个「按名字取密钥」的下沉函数再迁移。

### D8 · 外发默认关闭

**结论**：新增设置 `routeBackend: 'off' | 'heuristic' | 'jev'`，默认 `'off'`。`'off'` 时 `entry route` 直接报错并提示怎么开。

**理由**：`README.md:266` 明确把「交给第三方」列为三个不安全出口之一。默认开启等于擅自改变产品的安全边界。

**外发内容（用户已确认）**：`标题 + desc + tag`。**不发**字段 key/label、不发字段值、不发附件名。这一条要在 `prompt.ts` 里成为唯一实现，并由 `--dry-run` 的 payload 证明。

### D9 · 缓存键 = (query, 树版本, 后端)

**结论**：内存级 LRU，键为 `query + '|' + 树的 (id, updatedAt) 摘要 + backend`。不落盘。

**理由**：测试要能离线跑；同一次会话里反复 route 同一句话是常见操作（agent 重试）。树变了（任何条目增删改）缓存自然失效。

**备选**：落盘缓存 —— 会把「哪些 query 被搜过」写进磁盘，属于额外的隐私面，不做。

### D10 · 面板调试页：`tab: false` 的隐藏视图

**结论**：新增 `src/web/frontend/pages/route/index.tsx`，在 `VIEWS` 里登记 `tab: false`（不进导航，但可深链访问）。页面 = 一个需求输入框 + 结果候选列表（标题 / 路径 / 概率 / 命中层 / 是否低置信）。

**理由**：用户要「作为一个面板的调试模式存在」。`tab: false` 正好是项目已有的「登记但不出现在导航」机制（`src/web/frontend/route/registry.ts:31` 的注释），不需要新造概念。

**约束**：视图里只能调 `/api/entries/route`（已由 action 声明），不能另写一套请求——`consistency.test.mjs` 会核对视图里的 `/api` 字面量都能反查到 action。

## 五、接口 / 代码骨架

### Jev 请求形状（用户提供的 curl + 检索到的文档，二者一致）

```http
POST {baseUrl}/v1/systemone
Authorization: Bearer $JEVMODEL_API_KEY
Content-Type: application/json
Idempotency-Key: <可选，≤100 字符>

{
  "state": "<情境：需求 + 当前所在位置>",
  "model": "jev-latest",
  "questions": {
    "<question 名>": {
      "type": "choice",
      "instructions": "<这一层要判什么>",
      "criteria": { "<key>": "<这个选项是什么>" }
    }
  }
}
```

**question 类型**（jevmodel.org 文档）：

| type | criteria 形状 | 响应字段 |
| --- | --- | --- |
| `choice` | 对象 `{key: 描述}`，2–20 个 key | `{type:'choice', choice:'<key>', probabilities:{key:p,...}, confidence:p}` |
| `noul` | 对象 `{true: 描述, false: 描述}` | `{type:'noul', noul: 0–1}` = P(yes) |
| `score` | 字符串数组，2–10 档 | `{type:'score', score:<加权均值>, legend:[...], probabilities:{level:p}, confidence}` |
| `box` | 实验性，需 `jev-preview` | 归一化边缘 + confidence |

**响应**：

```json
{ "model": "jev-latest", "answers": { "<question 名>": { ... } }, "usage": { "input_tokens": 0, "output_tokens": 0 } }
```

**限制与错误**（jevmodel.org 文档；`state` ≤ 1,000,000 字符，1–8 个 question）：

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| 400 | 请求形状错（detail 会指名哪个 question） | 不重试，直接 `fallback` + 原样带出 detail |
| 402 | 余额不足（`insufficient_credits`），不计费 | 不重试，`fallback.reason='http-402'`，提示充值 |
| 429 | 超过 120 次/分钟 | 按 `Retry-After` 退避一次；再失败就 `fallback` |

> ⚠️ 以上 schema 来自 jevmodel.org 文档的**检索摘要**与用户提供的 curl 示例，二者互相印证；但 `jevmodel.org`、`jevwiki.ai` 的原文抓取在本次会话中全部被网络策略拦下。**选项上限（20 vs 255）、question 上限（8 vs 6 vs 20）在不同来源之间冲突**，实现时以真实接口的 400 报文为准，并把上限做成常量。

### action 声明（`src/modules/route/index.ts`）

```ts
import * as service from './service.ts';

export default {
  id: 'route',
  title: '定位',
  order: 620,
  actions: [
    {
      id: 'entry.route',
      cli: ['entry', 'route'],
      http: ['GET', '/api/entries/route'],
      summary: '按一句需求在目录树里逐层定位条目（desc 为判别依据）；无网络时回落关键词打分',
      flags: {
        q: { type: 'string', required: true, hint: '要找什么（一句自然语言）' },
        from: { type: 'string', hint: '从哪个条目开始下钻（缺省 = 根）' },
        backend: { type: 'string', enum: ['off', 'heuristic', 'jev'], hint: '覆盖设置里的 routeBackend' },
        'max-depth': { type: 'number', default: 8 },
        beam: { type: 'number', default: 3, hint: '每层保留几条分支（1–8，也是单次请求的 question 数上限）' },
        'min-prob': { type: 'number', default: 0.6, hint: '概率达到多少就判定命中并停止展开' },
        'max-calls': { type: 'number', default: 8 },
        'dry-run': { type: 'boolean', hint: '只打印出站 payload，不真的发请求' },
      },
      run: (ctx) => service.routeEntry(ctx),
      render: (d) => service.renderRoute(d),
    },
  ],
};
```

> **路由遮蔽风险**：`GET /api/entries/route` 与已有的 `GET /api/entries/:ref`（`entry.get`）同段数、同前缀，能正确命中只依赖 `src/runtime/spec.ts:211` 的 `compareRoutes`「字面量段优先」。不要「顺手」把那个排序改成声明顺序，否则 `route` 会被当成一个叫 `route` 的条目 ref。

### 结果形状

```ts
interface RouteResult {
  status: 'ok';
  q: string;
  backend: 'off' | 'heuristic' | 'jev';
  hits: Array<{
    id: string;
    title: string;
    desc: string;
    path: string[];                 // 根 → 命中条目的标题链
    score: number;                  // 路径累计概率（各层所选概率之积）
    steps: Array<{                  // 逐层决策，用于解释
      depth: number;
      question: string;             // question 名（= branch 的 ref）
      picked: string;
      p: number;
      runnerUp?: string;
      runnerUpP?: number;
      noneP?: number;               // 「都没有」拿到的概率质量
    }>;
  }>;
  cost: { depth: number; calls: number; ms: number; inputTokens: number };
  lowConfidence: boolean;
  missingDesc: Array<{ id: string; title: string }>;
  prefiltered?: Array<{ node: string; dropped: number }>;
  truncated: boolean;
  fallback?: { reason: string; detail?: string; searchTotal: number };
}
```

### 递归骨架（`router.ts`）

```ts
export async function walk(store: Store, opts: RouteOptions, judge: Judge): Promise<RouteResult> {
  let beam: Branch[] = [{ node: startNode, p: 1, steps: [] }];
  const hits: Hit[] = [];
  let calls = 0, depth = 0;

  while (beam.length && depth < opts.maxDepth && calls < opts.maxCalls) {
    // ① 每支一个 question（一个 branch = 一个 choice）
    const branches = beam.slice(0, Math.min(opts.beam, MAX_QUESTIONS)); // ≤ 8
    const asks = branches
      .map((b) => ({ branch: b, kids: childrenOf(store, b.node?.id ?? null) }))
      .filter((x) => x.kids.length > 0)
      .map((x) => ({ ...x, kids: prefilter(x.kids, opts.q, MAX_CHOICE_OPTIONS - 2) })); // D5
    if (!asks.length) break;

    // ② 一次请求带多个 question（state 共享，D3）
    const answers = await judge.ask(opts.q, asks, opts.signal);
    calls++;

    // ③ 命中判定 / 剪枝 / 下一层
    const next: Branch[] = [];
    for (const [i, a] of asks.entries()) {
      const probs = answers[i];
      const pSelf = probs.get('SELF') ?? 0;
      if (pSelf >= opts.minProb) { hits.push(toHit(a.branch, pSelf)); continue; }
      for (const kid of a.kids) {
        const p = probs.get(kid.id) ?? 0;
        if (p >= opts.minProb) hits.push(toHit(childBranch(a.branch, kid, p), p));
        else if (p > 0) next.push(childBranch(a.branch, kid, p));
      }
    }
    beam = next.sort((x, y) => y.p - x.p).slice(0, opts.beam);
    depth++;
  }
  return assemble(hits, { depth, calls });
}
```

### `prompt.ts` 的核心（唯一出站序列化点）

```ts
/** 一个 branch → 一个 choice question。criteria 的 key 就是选项。 */
export function questionOf(q: string, branch: Branch, kids: StoreEntry[], selfLabel: string) {
  const criteria: Record<string, string> = {};
  for (const kid of kids) criteria[kid.id] = describeCandidate(kid);   // 标题 —— desc #tags · N 子条目
  criteria.SELF = selfLabel;                                          // 「就是当前这条：<标题>」
  criteria.NONE = '这一支都不合适';
  return {
    type: 'choice' as const,
    instructions: `用户要找：${q}。下面哪一个最接近？（都不像就选 NONE）`,
    criteria,
  };
}

/** 候选描述的唯一拼装点：desc 截断到 desc-max，避免单次请求被长文本撑爆。 */
export function describeCandidate(e: StoreEntry, descMax = 120): string {
  const d = String(e.desc ?? '').trim();
  const cut = d.length > descMax ? `${d.slice(0, descMax)}…` : d;
  const tags = (e.tags || []).map((t) => `#${t}`).join(' ');
  return `${e.title || '（无名）'} —— ${cut || '（未写说明）'}${tags ? ` ${tags}` : ''}`;
}
```

## 六、职责边界

| 关注点 | 归谁 |
| --- | --- |
| 「这一层问什么、选谁、何时停」 | `router.ts` |
| 「怎么把一次判断变成一次 HTTP 调用」 | `backends/jev.ts` |
| 「候选文本怎么拼、发什么字段」 | `prompt.ts`（唯一实现，dry-run 复用它） |
| 「外发开不开、用哪个后端、域名」 | `settings`（`routeBackend` / `routeBaseUrl`）+ `judge.ts` 读它 |
| 「token 从哪来」 | 环境变量 `JEVMODEL_API_KEY`，只被 `backends/jev.ts` 读 |
| 「条目树长什么样」 | `core/tree.ts`（不改） |
| 「条目 desc 从哪来」 | `core/store.ts` / `core/db/repo.ts`（不改） |
| 「没有匹配时怎么提示」 | `render` 层文案，不参与决策 |

**不做的事**：`route` 不写 store、不改条目、不建条目。它只读。

## 七、改动范围（影响面）

| 模块 | 现状 | 改后 | 影响 |
| --- | --- | --- | --- |
| `src/modules/route/` | 不存在 | 新增 7 个文件（最大 `router.ts` 预计 ~250 行） | 新模块，`loadModules()` 自动装载 |
| `src/web/frontend/pages/route/` | 不存在 | 新增调试页 | `VIEWS` 登记 + 字面量 `import()` |
| `src/web/frontend/route/registry.ts` | 3 个视图 | 加 1 行（`tab: false`） | 一致性测试会核对 |
| `src/modules/settings/service.ts` | 7 个设置项 | 加 `routeBackend`（枚举）、`routeBaseUrl`（字符串） | `SETTING_KEYS` + `SCHEMA` 各加一行 |
| `src/core/store-shape.ts` | `defaultSettings()` 7 项 | 加 `routeBackend: 'off'`、`routeBaseUrl: ''` | 老库读一次自动补 |
| `src/modules/entries/search.ts` | 扁平搜索 | 不改 | 作为 fallback 复用 |
| `assets/nx-sk/references/` | 16 篇 | 新增 `A16-按需求定位条目.md` | 用户向文档 |
| `CHANGELOG.md` | — | 加一条 | 用户可见行为变化 |

## 八、迁移 / 实施路径

| 步 | 内容 | 可独立验收 |
| --- | --- | --- |
| S1 | `heuristic` 后端 + `router` + action 骨架，**不接任何网络** | `entry route --backend heuristic` 在临时 HOME 里返回带路径的 hits；`--json` 形状稳定 |
| S2 | 设置项 `routeBackend` / `routeBaseUrl` + `off` 语义 + `--dry-run` 打印 payload | `routeBackend=off` 时命令明确报错；`--dry-run` 的 payload 与 `prompt.ts` 输出逐字一致 |
| S3 | `backends/jev.ts`（fetch + 超时 + 402/429 分类 + 多 question 合并） | mock server 跑通；超时/402 时回落 `entry search` 且 `fallback.reason` 正确 |
| S4 | 面板调试页（`tab: false`） | 深链可访问；输入一句话能列出候选与概率 |
| S5 | 真实 token 联调 + 校准 `min-prob` / `beam` | 用一批真实查询对照 `entry search` 的命中率；调完把默认值写进文档 |
| S6 | 文档 + CHANGELOG | `assets/nx-sk/references/A16-*.md` 与实现一致 |

**S1 就能独立产生价值**：纯本地的 desc 关键词打分 + 逐层递归，已经比现在的 `entry search` 更懂层级。

## 九、验收标准

| # | 验证项 | 方法 |
| --- | --- | --- |
| 1 | 模块装载自检通过 | `node --test tests/unit/consistency.test.mjs` |
| 2 | 视图 ↔ `VIEWS` ↔ `/api` 对账 | 同上；`pages/route` 必须登记且用字面量 `import()` |
| 3 | `--dry-run` 不外发 | mock server 断言 0 次请求；stdout 含完整 payload |
| 4 | **外发内容不含字段值** | 断言 payload 里不出现任何 `values` 内容、不含字段 key/label、不含附件名 |
| 5 | **token 不进任何响应** | `GET /api/bootstrap` 与 `GET /api/settings` 的响应里 grep 不到 token 子串 |
| 6 | `routeBackend=off` 明确失败 | 退出码非 0，错误信息含「如何开启」 |
| 7 | 超时降级 | mock server 延迟 > timeout，断言 `fallback.reason === 'timeout'` 且 `hits` 非空（来自 `entry search`） |
| 8 | 402 / 429 不重试爆炸 | mock 返回 402，断言只请求 1 次；429 断言按 `Retry-After` 只重试 1 次 |
| 9 | 多 question 合并 | mock 断言「同一层的 3 个 branch」只产生 1 次 HTTP 请求 |
| 10 | 扇出预筛 | 造 25 个子条目，断言 criteria 的 key 数 ≤ 20 且结果带 `prefiltered` |
| 11 | 环安全 | 构造 A→B→A 的坏数据，断言不无限递归（`max-depth` 兜底） |
| 12 | desc 缺失标注 | 临时 HOME 建两条无 desc 条目，断言 `lowConfidence === true` 且 `missingDesc` 含这两条 |
| 13 | 行数预算 | `npx eslint .` 不出现 line-budget 报错 |
| 14 | 全量门禁 | `npx eslint . && npx vite build && node --test && node tests/smoke.mjs` 全绿 |

## 十、待用户拍板的决策

| # | 决策 | 推荐 |
| --- | --- | --- |
| 1 | token 吊销重发 | **立刻做**。本次对话里的明文 token 应视为已泄露 |
| 2 | 是否引入 `@typesafe-ai/sdk` | **不引**（D1）。先手写 fetch，需要时再换 |
| 3 | `choice` 选项上限按 20 还是 255 | **先按 20**（最保守），真实 400 报文出现再放宽 |
| 4 | ~~`NONE` 概率高时返回什么~~ | **已定**：不产出 hit、不建议祖先（用户原话「不存在就不存在呗」） |
| 5 | `routeBaseUrl` 是否暴露到设置页 | 建议暴露（便于指向自建代理）；token 永不暴露 |

> **`noul` / `score` / `box` 不需要**：用户提供的 curl 示例里四类 question 都出现了，但本设计只用 `choice`——递归的每一步都是「N 选 1」，`noul`（是/否）无法同时给出「是哪一个」，`score`（有序档位）与「找条目」的语义不匹配，`box` 是实验性目标定位。它们不进 `prompt.ts`。

## 十一、参考

**本仓库现状（本次实际读过的代码）**

- `src/modules/entries/search.ts:33` —— `EntrySearchHit` 无 `desc`、无层级
- `src/modules/entries/search.ts:60` —— 搜索的 `hay` 只有 title / tags / 字段 key·label / 非敏感字段值，**不含 desc**
- `src/modules/entries/search.ts:74` —— 排序键是 `updatedAt` 倒序，不是匹配度
- `src/core/tree.ts:12` `childrenOf` / `:19` `ancestorsOf` / `:35` `subtreeOf` / `:56` `wouldCycle`
- `src/core/store-shape.ts:142` —— `desc: String(raw.desc ?? '')`
- `src/core/db/repo.ts:134-135` —— `entries.description` 列
- `src/core/default-entry.ts:160` / `:196` —— `status` 里 desc 的展示与「N 条还没写 desc」统计
- `src/modules/entries/crud.ts:56` —— `--missing-desc` 过滤
- `src/modules/settings/service.ts:12` / `:24` —— `SETTING_KEYS` / `SCHEMA`（settings 明文）
- `src/runtime/spec.ts:167` —— `applySpec` 的强转与 required 校验
- `src/runtime/spec.ts:211` —— `compareRoutes`「字面量段优先」
- `src/runtime/registry.ts:47` —— `selfCheckActions`
- `src/web/frontend/route/registry.ts:31` —— `tab: false` 机制
- `tests/unit/consistency.test.mjs` —— 四张表对账 + 字面量 `import()` 断言
- `eslint.config.js:49` —— `SIBLING_MODULES`
- `README.md:266-268` —— 三个不安全出口

**外部资料**

- jevmodel.org 文档：`POST /v1/systemone`、Bearer 鉴权、`state` ≤ 1,000,000 字符、1–8 个 question、choice 2–20 选项、`answers`/`usage` 响应、402/429 语义 —— `https://jevmodel.org/zh/docs/`（**检索摘要，原文未抓取**）
- 迁移说明 `/preview/evaluation` → `/v1/systemone`（`probability`/`chosen`/`expectation` → `noul`/`choice`/`score`，choice 概率改为 map）—— `https://jevwiki.ai/raw/wiki/reference/migrating-to-v1.md`（检索摘要）
- `@typesafe-ai/sdk` v0.7.0：Node 22+、`baseURL` 后拼 `/v1/systemone`、默认 `maxRetries: 4`、zstd 压缩 —— npm / `https://github.com/thatjuan/agent-skills/.../sdk-javascript.md`（检索摘要）
- jevmodel.org 的 MCP server（`https://jevmodel.org/mcp`，工具 `jev_decide` / `jev_noul` / `jev_choice` / `jev_score`，120 req/min）—— `https://jevmodel.org/agent-tools/`（检索摘要）
- Scale AI：Jev 1.14 ECE = 0.019 —— `https://labs.scale.com/blog/to-jev-or-not-to-jev`
- Sentient Index 预注册检验：ECE 0.045（门槛 0.05），「无定论」 —— `https://zenodo.org/records/23287930`
- 校准审计：Choice 无信息时给 0.83–0.93 —— `https://zenodo.org/records/23179064`
- 「作为 agent 控制器增加成本未提升成功率」 —— `https://export.arxiv.org/pdf/2610.24649`

> ⚠️ 所有外部条目的原文在本次会话中**均未成功抓取**（`openrouter.ai`、`jevmodel.net`、`jevwiki.ai`、`raw.githubusercontent.com` 被网络策略拦截）。版本号、价格、延迟、选项上限全部来自搜索摘要，实现前必须用真实接口复核。
