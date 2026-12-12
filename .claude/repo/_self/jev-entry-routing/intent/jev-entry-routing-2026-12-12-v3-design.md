# Intent: 用 Jev 决策模型 + 条目 desc 做目录树自递归定位（设计稿 v3）

> **Date:** 2026-12-12
> **Topic:** jev-entry-routing
> **类型:** intent doc（预测设计）
> **版本:** v3（相对 v2：**推翻 D1**——后端改用官方 `@typesafe-ai/sdk`，不再手写 fetch。理由见「本版推翻的结论」。其余章节沿用 v2，本文只重写受影响的部分）
> **状态:** 候选
> **核心问题:** 怎么把「按一句需求找条目」拆成目录树上逐层的可校准选择，并在不擅自外发隐私的前提下可降级

## 原始请求（用户原话）

> 我希望把他结合到我的nxsk里面  提出一个需求 进行快速检索到对应的条目,通过目录的自递归,发现合适的条目 每个条目添加对应的desc用作决策的依据?

### 后续轮次的补充请求（逐字，已按「密钥绝不落盘」规则把 token 替换为占位符）

> [原文此处含一个明文 API token，已替换为 `sk-<REDACTED>`]  这个是jev的token ,curl https://jevmodel.org/v1/systemone \   -H "Authorization: Bearer $JEVMODEL_API_KEY" \   -H "Content-Type: application/json" \   -d '{   "state": "…",   "model": "jev-latest",   "questions": {     "team": {       "type": "choice",       "instructions": "这张工单应该由哪个团队处理？",       "criteria": {         "账单": "…",         "技术": "…",         "账户": "…"       }     },     "today": { "type": "noul", … },     "frustration": { "type": "score", … },     "churn": { "type": "noul", … }   } }'  这是给的案例,当然我还是希望如果有jev的官方sdk 就使用sdk 然后配置域名和key即可

> 如果允许外发，发出去的内容范围？ → **标题 + desc + tag**

> 当所有分支都判「都不合适」时，返回什么？ → **在jev的判断里面给一个选择 都没有就行 , 然后如果jev选择不存在 就不存在呗**

> 面板要不要入口？ → **添加一个搜索框 输入需求的文本 然后给出候选条目 作为一个面板的调试模式存在**

### 本版新增的原始请求（逐字）

> 为什么0运行时依赖 我的原则都是能导入就导入呀

## 轻微重写版（仅修错别字与口癖）

> 为什么是零运行时依赖？我的原则都是能导入就导入呀。

## 本版推翻的结论

v2 的 D1 用三条理由否掉了 SDK，改用内置 `fetch`。**三条里有两条经实测为假，另一条是真但可以绕开。**

### 实测证据（把 `@typesafe-ai/sdk@0.7.0` 装进隔离目录、对着本地 mock server 跑）

| v2 的说法 | 实测 | 结论 |
| --- | --- | --- |
| 「引 SDK 会打破服务端零运行时依赖」 | `package.json` **没有 `dependencies` 字段**；单文件 `dist/index.mjs` 47KB，无传递依赖 | **假** |
| 「默认 `retry.maxRetries = 4`，402 余额不足也会重试」 | `DEFAULT_RETRY_POLICY = { maxRetries: 2, httpStatuses: {408, 429, 500–599}, respectRetryAfter: true }`；mock 返回 402 时**只发 1 次请求** | **假** |
| 「要求 Node 22+」 | `engines: { node: ">=22" }` | **真** |

请求形状实测（与用户 curl 一致）：

```
POST /v1/systemone
Authorization: Bearer <key>
{"state":"…","questions":{…},"model":"jev-latest"}
```

`criteria` 的值原样透传（传描述字符串不会被改写），`baseURL` / `apiKey` 均可配置，也认 `TYPESAFE_BASE_URL` / `TYPESAFE_API_KEY`。

### 「零运行时依赖」这句话的来历与实况

- 出处是 `README.md:38` 的注释：`pnpm install # 只为构建面板；CLI 侧零依赖`。
- **没有任何测试或 lint 规则在守它**（`tests/`、`eslint.config.js` 里都没有依赖相关断言）。
- 而且它只对了一半：`unist-util-visit` 就在 `dependencies` 里（`src/shared/fields/md/smart.ts:14` 使用）。CLI 运行时不加载它，只是因为服务端没有 import 到那条链——**「零依赖」的实际含义是「没被加载」，不是「没被安装」**；`npm i -g nx-sk` 照样会装。

**结论**：拿一句没人守、且已经半失效的口号去否掉用户「能导入就导入」的原则，是错的。本版改用 SDK。

## 本版要验证的假设

1. **H1**：把「全局模糊检索」拆成「逐层 N 选 1」之后，每一层的候选集足够小，判断难度显著低于一次看全库。
2. **H2**：`desc` 作为主判别信号，在「条目名相近但用途不同」的场景下，比标题关键词匹配准确率高。
3. **H3**：`state` 在所有 question 之间共享，一次请求可带最多 8 个 question——同一层的多个分支可合并成一次调用，**请求数 ≈ 树深度**（但 token 成本不随之降到 1×）。
4. **H4**：外发默认关闭 + 本地启发式降级，不会让这个能力在「不想联网」的用户那里变成死功能。
5. **H5**：`choice` 的选项上限（20 或 255，来源冲突）配合 `NONE` 哨兵，足以覆盖真实目录树的扇出。
6. **H6（本版新增）**：用 SDK 而不是手写 fetch，在**动态 import** 的前提下不会破坏 README 承诺的「Node >= 18.17 可运行 CLI」——不用 Jev 的人根本不加载它。

## 一、设计原则

| # | 原则 | 体现 |
| --- | --- | --- |
| 1 | 决策与传输分离 | `router` 只负责「该问什么、怎么走」，`judge` 只负责「问一次，拿回概率」。换模型 = 换一个 judge 实现 |
| 2 | **能导入就导入** | 不为了「少一个包」手写协议层。SDK 有官方实现就用官方实现（本版修正） |
| 3 | 候选必须自解释 | 每个候选带 `title / desc / tags / childCount` |
| 4 | 停与选同级 | `SELF` 与 `NONE` 都是 `choice` 的选项，不是异常分支 |
| 5 | 预算优先 | 层数 / 请求数 / 耗时都有硬上限，超预算立即返回当前最优 + `truncated` |
| 6 | 永远有退路 | 任何 judge 失败 → 回落 `entry search`，结果多一个 `fallback` 字段 |
| 7 | 出站可审计 | `--dry-run` 打印完整出站 payload；开启外发需要显式设置 |
| 8 | 能力只写在 action 里 | 新模块 `route` 的 `actions[]` 同时声明 `cli` 与 `http`，面板复用同一个 action |
| 9 | 密钥不进仓库、不进 store | 只读环境变量；settings 里只放「开不开 / 用哪个后端 / 域名」 |
| 10 | **重依赖延迟加载** | 只在真的要用 Jev 时才 `await import('@typesafe-ai/sdk')`，不拖慢启动、不抬高最低 Node 版本 |

## 二、模块拆分

```
src/modules/route/
├── index.ts        # action 声明：entry route（cli + http）
├── service.ts      # 门面：re-export
├── router.ts       # 目录树自递归（分层束搜索）+ 预算控制 + 结果组装
├── judge.ts        # 适配层：选 backend，统一成 judge.ask(branches) → 每支的概率表
├── backends/
│   ├── jev.ts      # @typesafe-ai/sdk（动态 import）+ 多 question 合并
│   ├── heuristic.ts# 无网络兜底：desc/title/tag 关键词打分
│   └── index.ts    # backend 工厂
└── prompt.ts       # 候选 → questions 的序列化（唯一实现，dry-run 打印的就是它）

src/web/frontend/pages/route/
└── index.tsx       # 面板调试页：一个输入框 + 候选列表（tab: false，不进导航）
```

其余拆分理由同 v2：`eslint.config.js:49` 的 `SIBLING_MODULES` 禁止模块互相 import；`entries/` 已有 10 个文件；`route` 只读 `core/tree.ts` 与 `core/store.ts`。

## 三、数据流

同 v2。唯一变化在 `backends/jev.ts`：

```
router.walk 每层 → 组装 N 个 question（N ≤ 8）
  → jev.ts: const { TypeSafeClient, choice } = await import('@typesafe-ai/sdk')
  → client.systemOne({ state, questions })
  → 读 answers[q].probabilities（choice 类型）
  → 归一成 Map<optionKey, p> 交给 router
```

## 四、关键决策

### D1 ·（本版推翻）用 `@typesafe-ai/sdk`，动态 import

**结论**：

```ts
// backends/jev.ts —— 唯一的 SDK 接触点
let cached: { client: unknown; choice: unknown } | null = null;
async function sdk() {
  if (!cached) {
    const m = await import('@typesafe-ai/sdk');   // 动态：不用 Jev 的人不加载
    cached = { client: m.TypeSafeClient, choice: m.choice };
  }
  return cached;
}

export const jevBackend: Judge = {
  name: 'jev',
  kind: 'probability',
  async ask(query, branches, signal) {
    const { client: Ctor, choice } = await sdk();
    const client = new Ctor({ apiKey: env('JEVMODEL_API_KEY'), baseURL: settings.baseUrl, timeout: opts.timeout });
    const questions = Object.fromEntries(branches.map((b, i) => [qName(i), choice(b.instructions, b.criteria)]));
    const res = await client.systemOne({ state: query, questions });
    return branches.map((b, i) => new Map(Object.entries(res.answers[qName(i)].probabilities)));
  },
};
```

**理由**：

1. 用户原则是「能导入就导入」，且官方 SDK 确实零传递依赖——不引它没有收益，只有自写协议层的维护成本。
2. SDK 已经处理了重试（`maxRetries: 2`，只重试 408/429/5xx）、`Retry-After`、超时、错误分类（`APIError` 带 `status`）。这些正是 v2 打算自己写的那部分。
3. `baseURL` + `apiKey` 两个配置就能指向 jevmodel.org，正是用户要的「配置域名和 key 即可」。

**为什么用动态 import 而不是静态**：

- SDK 声明 `engines.node >= 22`，而 README 承诺「运行 CLI 与面板仍只需 >= 18.17」（`README.md:20`、`:31`）。
- 静态 import 会让**所有**用户在启动时就加载它，Node 18 上可能直接炸；动态 import 把影响限制在「真的开了 `routeBackend=jev` 的那一刻」。
- 代价：首次调用多几毫秒。可接受。

**仍然要自己写的部分**（SDK 不提供的）：

| 能力 | 为什么 SDK 给不了 |
| --- | --- |
| 多 branch → 多 question 的映射 | 业务语义 |
| 概率归一与阈值判定 | 业务语义 |
| 402 的**语义**（余额不足 → 不重试、提示充值） | SDK 确实不重试 402（已实测），但错误分类要我们映射成 `fallback.reason` |
| 候选文本拼装与截断 | 业务语义 |
| 出站 payload 审计 | 业务语义 |

**备选**：手写 `fetch`（v2 的方案）。**如果 SDK 的 `engines.node >= 22` 成为不可接受的硬约束**（比如要支持 Node 18 用户用 Jev），就退回手写——那时协议层只有 40 行左右，成本可控。这个备选要保留在 `backends/` 的注释里。

**要接受的一处项目内不一致**：`package.json` 的 `engines` 是 `>=22.13.0`，README 却说 CLI 只需 18.17。这是仓库既有矛盾，不是本次引入；本版选择「不动 README、用动态 import 绕开」，并在文档里记一笔。

### D2–D10 · 沿用 v2

| 决策 | 结论 | 是否变化 |
| --- | --- | --- |
| D2 每层三角色 | 候选 + `SELF` + `NONE` | 不变 |
| D3 分层束搜索 | `beam ≤ 8`（= question 数上限）；请求数 ≈ 树深度；token 仍随 question 数增长 | 不变 |
| D4 提前停止 | 概率型用 `min-prob`；score 型用 `top1-top2 ≥ margin` | 不变 |
| D5 扇出预筛 | 子条目 > 19 时先按关键词取 top 19 | 不变 |
| D6 desc 缺失 | 回退信号 + `lowConfidence` + `missingDesc` | 不变 |
| D7 密钥来源 | 环境变量 `JEVMODEL_API_KEY` | 不变（SDK 也认 `TYPESAFE_API_KEY`，我们只读前者，避免和别的工具撞名） |
| D8 外发默认关 | `routeBackend` 默认 `'off'`；外发 = 标题 + desc + tag | 不变 |
| D9 缓存 | 内存 LRU，键 = (query, 树摘要, backend) | 不变 |
| D10 面板调试页 | `tab: false` 的隐藏视图 | 不变 |

## 五、接口 / 代码骨架

### 依赖变更

```jsonc
// package.json —— 从 devDependencies 之外新增（进 dependencies）
"dependencies": {
  "@typesafe-ai/sdk": "^0.7.0"
}
```

> 这会进入 `dependencies`，`npm i -g nx-sk` 会装它。这是「能导入就导入」原则的直接结果，也是本版接受的成本。

### 出站请求（由 SDK 生成，形状已实测）

```json
{
  "state": "用户要找：上次那个部署用的 docker compose",
  "questions": {
    "b0": {
      "type": "choice",
      "instructions": "用户要找：…。下面哪一个最接近？（都不像就选 NONE）",
      "criteria": {
        "e_a1": "项目A —— docker compose 放哪 #部署 · 3 个子条目",
        "e_a2": "项目B —— k8s 清单 #部署",
        "SELF": "就是当前这条：部署",
        "NONE": "这一支都不合适"
      }
    }
  },
  "model": "jev-latest"
}
```

### 结果形状

同 v2：`hits[]`（id/title/desc/path/score/steps）+ `cost`（depth/calls/ms/inputTokens）+ `lowConfidence` + `missingDesc` + `prefiltered` + `truncated` + `fallback`。

### action 声明

同 v2（`entry route`，`cli: ['entry','route']`，`http: ['GET','/api/entries/route']`，flags 含 `q` / `from` / `backend` / `max-depth` / `beam` / `min-prob` / `max-calls` / `dry-run`）。

> **路由遮蔽风险仍在**：`GET /api/entries/route` 与 `GET /api/entries/:ref` 同段数同前缀，能正确命中只依赖 `src/runtime/spec.ts:211` 的 `compareRoutes`「字面量段优先」。

## 六、职责边界

| 关注点 | 归谁 |
| --- | --- |
| 「这一层问什么、选谁、何时停」 | `router.ts` |
| 「怎么调 Jev」 | `backends/jev.ts`（唯一 import SDK 的地方） |
| 「候选文本怎么拼、发什么字段、截断多长」 | `prompt.ts`（唯一实现，dry-run 复用它） |
| 「外发开不开、用哪个后端、域名」 | `settings` + `judge.ts` |
| 「token 从哪来」 | 环境变量 `JEVMODEL_API_KEY`，只被 `backends/jev.ts` 读 |
| 「重试 / 超时 / 错误分类」 | **SDK**（我们只做语义映射） |
| 「条目树 / desc 从哪来」 | `core/tree.ts`、`core/store.ts`（不改） |

**不做的事**：`route` 不写 store、不改条目、不建条目。它只读。

## 七、改动范围（影响面）

| 模块 | 现状 | 改后 | 影响 |
| --- | --- | --- | --- |
| `package.json` | `dependencies` 9 项（全是前端） | 加 `@typesafe-ai/sdk` | **首个服务端运行时依赖**；`npm i -g` 会装 |
| `src/modules/route/` | 不存在 | 新增 7 个文件 | 新模块，`loadModules()` 自动装载 |
| `src/web/frontend/pages/route/` | 不存在 | 新增调试页 | `VIEWS` 登记（`tab: false`）+ 字面量 `import()` |
| `src/modules/settings/service.ts` | 7 项 | 加 `routeBackend`、`routeBaseUrl` | `SETTING_KEYS` + `SCHEMA` |
| `src/core/store-shape.ts` | 7 项默认设置 | 加两项 | 老库读一次自动补 |
| `assets/nx-sk/references/` | 16 篇 | 新增 `A16-按需求定位条目.md` | 用户向文档 |
| `CHANGELOG.md` | — | 加一条 | 用户可见行为变化 |

## 八、迁移 / 实施路径

| 步 | 内容 | 可独立验收 |
| --- | --- | --- |
| S1 | `heuristic` 后端 + `router` + action 骨架，**不接任何网络** | `entry route --backend heuristic` 在临时 HOME 里返回带路径的 hits |
| S2 | 设置项 + `off` 语义 + `--dry-run` 打印 payload | `routeBackend=off` 时明确报错；payload 与 `prompt.ts` 逐字一致 |
| S3 | `backends/jev.ts`（SDK 动态 import + 多 question 合并 + 错误映射） | mock server 跑通；402/429/超时各自映射到正确的 `fallback.reason` |
| S4 | 面板调试页（`tab: false`） | 深链可访问；输入一句话能列出候选与概率 |
| S5 | 真实 key 联调 + 校准 `min-prob` / `beam` | 一批真实查询对照 `entry search` 的命中率 |
| S6 | 文档 + CHANGELOG | `A16-*.md` 与实现一致 |

## 九、验收标准

| # | 验证项 | 方法 |
| --- | --- | --- |
| 1 | 模块装载自检 | `node --test tests/unit/consistency.test.mjs` |
| 2 | 视图 ↔ `VIEWS` ↔ `/api` 对账 | 同上 |
| 3 | **不用 Jev 时不加载 SDK** | 在 `routeBackend=heuristic` 下跑 CLI，断言 `@typesafe-ai/sdk` 不在已加载模块里（`process.getBuiltinModule` 不适用，可用 mock：把 SDK 的 import 包一层计数） |
| 4 | `--dry-run` 不外发 | mock server 断言 0 次请求；stdout 含完整 payload |
| 5 | **外发内容不含字段值** | 断言 payload 里不出现任何 `values` 内容、不含字段 key/label、不含附件名 |
| 6 | **token 不进任何响应** | `GET /api/bootstrap` 与 `GET /api/settings` 的响应里 grep 不到 token 子串 |
| 7 | `routeBackend=off` 明确失败 | 退出码非 0，错误信息含「如何开启」 |
| 8 | 超时降级 | mock 延迟 > timeout，断言 `fallback.reason === 'timeout'` 且 `hits` 非空 |
| 9 | 402 只请求 1 次 | mock 返回 402，断言请求计数 = 1（SDK 已实测不重试 402，这里防回归） |
| 10 | 多 question 合并 | mock 断言「同一层 3 个 branch」只产生 1 次 HTTP 请求 |
| 11 | 扇出预筛 | 造 25 个子条目，断言 criteria key 数 ≤ 20 且结果带 `prefiltered` |
| 12 | 环安全 | A→B→A 的坏数据不无限递归 |
| 13 | desc 缺失标注 | 两条无 desc 条目 → `lowConfidence === true` 且 `missingDesc` 含它们 |
| 14 | 行数预算 | `npx eslint .` 无 line-budget 报错 |
| 15 | 全量门禁 | `npx eslint . && npx vite build && node --test && node tests/smoke.mjs` 全绿 |

## 十、待用户拍板的决策

| # | 决策 | 推荐 |
| --- | --- | --- |
| 1 | token 吊销重发 | **立刻做**（本次对话含明文 token） |
| 2 | 是否接受 `@typesafe-ai/sdk` 进 `dependencies` | **接受**（本版结论；用户原则：能导入就导入） |
| 3 | SDK 的 `engines.node >= 22` 怎么处理 | **动态 import 绕开**，不改 README 的 18.17 承诺；若以后要 Node 18 也用 Jev，退回手写 fetch |
| 4 | `choice` 选项上限按 20 还是 255 | **先按 20**（最保守），真实 400 报文出现再放宽 |
| 5 | `NONE` 概率高时返回什么 | **已定**：不产出 hit、不建议祖先（用户原话「不存在就不存在呗」） |
| 6 | `routeBaseUrl` 是否暴露到设置页 | 建议暴露（便于指向自建代理）；token 永不暴露 |

## 十一、参考

**本仓库（本次实际读过 / 跑过）**

- `README.md:20` / `:31` —— 承诺 CLI 与面板只需 Node >= 18.17
- `README.md:38` —— 「CLI 侧零依赖」的出处（**无任何测试或 lint 在守**）
- `package.json:18` —— `engines.node: ">=22.13.0"`（与上一条矛盾，既有问题）
- `package.json` `dependencies` —— 9 项，其中 `unist-util-visit` 被 `src/shared/fields/md/smart.ts:14` 使用；服务端无 import 链，故运行时不加载
- `tsconfig.build.json:26` —— `include: src/**/*.ts`（排除 `src/web/frontend/**`），即 `shared/fields/md/**` 会被 emit 但不被服务端加载
- `src/modules/entries/search.ts:33` / `:60` / `:74` —— `EntrySearchHit` 无 desc、无层级；匹配文本不含 desc；按 `updatedAt` 排序
- `src/core/tree.ts:12` / `:19` / `:35` / `:56` —— 递归原语
- `src/core/store-shape.ts:142` —— `desc` 归一
- `src/core/db/repo.ts:134-135` —— `entries.description`
- `src/core/default-entry.ts:160` / `:196` —— status 里 desc 的展示与缺失统计
- `src/modules/entries/crud.ts:56` —— `--missing-desc`
- `src/modules/settings/service.ts:12` / `:24` —— `SETTING_KEYS` / `SCHEMA`（明文）
- `src/runtime/spec.ts:167` / `:211` —— `applySpec`；`compareRoutes` 字面量优先
- `src/runtime/registry.ts:47` —— `selfCheckActions`
- `src/web/frontend/route/registry.ts:31` —— `tab: false` 机制
- `tests/unit/consistency.test.mjs` —— 四张表对账
- `eslint.config.js:49` —— `SIBLING_MODULES`
- `README.md:266-268` —— 三个不安全出口

**外部资料（SDK 部分为实测，文档部分为检索摘要）**

- `@typesafe-ai/sdk@0.7.0`（**实测**）：无 `dependencies`；`engines.node >= 22`；`baseURL` 默认 `https://api.typesafe.ai`，可被 `TYPESAFE_BASE_URL` 覆盖；`apiKey` 可被 `TYPESAFE_API_KEY` 覆盖；`DEFAULT_RETRY_POLICY = {maxRetries: 2, httpStatuses: {408,429,500–599}, respectRetryAfter: true}`；402 不重试（mock 实测 1 次请求）；`POST {baseURL}/v1/systemone`；zstd 压缩仅在 `zlib.zstdCompress` 存在时启用（Node ≥ 22.15）
- jevmodel.org 文档（**检索摘要，原文未抓取**）：`state` ≤ 1,000,000 字符；1–8 个 question；choice 2–20 选项（与 `jevwiki.ai` 的 255 冲突）；402 `insufficient_credits` / 429 120 次每分钟
- Scale AI：Jev 1.14 ECE = 0.019 —— `https://labs.scale.com/blog/to-jev-or-not-to-jev`
- 校准审计：Choice 无信息时给 0.83–0.93 —— `https://zenodo.org/records/23179064`
- 「作为 agent 控制器增加成本未提升成功率」 —— `https://export.arxiv.org/pdf/2610.24649`
