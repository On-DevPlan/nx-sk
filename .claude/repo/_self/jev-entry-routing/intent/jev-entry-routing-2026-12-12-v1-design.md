# Intent: 用 Jev 决策模型 + 条目 desc 做目录树自递归定位（设计稿 v1）

> **Date:** 2026-12-12
> **Topic:** jev-entry-routing
> **类型:** intent doc（预测设计）
> **版本:** v1（首版）
> **状态:** 试验
> **核心问题:** 怎么把「按一句需求找条目」拆成目录树上逐层的可校准选择，并在不外发隐私的前提下可降级

## 原始请求（用户原话）

> 我希望把他结合到我的nxsk里面  提出一个需求 进行快速检索到对应的条目,通过目录的自递归,发现合适的条目 每个条目添加对应的desc用作决策的依据?

## 轻微重写版（仅修错别字与口癖）

> 我希望把它结合到我的 nx-sk 里面，提出一个需求：进行快速检索到对应的条目，通过目录的自递归，发现合适的条目，每个条目添加对应的 desc 用作决策的依据？

## 本版要验证的假设

1. **H1**：把「全局模糊检索」拆成「逐层 N 选 1」之后，每一层的候选集足够小（通常 < 20），判断难度显著低于一次看全库。
2. **H2**：`desc` 作为主判别信号，在「条目名相近但用途不同」的场景下，比标题关键词匹配的准确率高（这正是当前 `entry search` 最常失败的场景）。
3. **H3**：Jev 的概率输出可以用来做**提前停止**（某一层概率足够高就直接下去，不必每层都展开），从而把调用次数压到接近「树的深度」而不是「树的宽度 × 深度」。
4. **H4**：外发默认关闭 + 本地降级，不会让这个能力在「不想联网」的用户那里变成死功能。

## 一、设计原则

| # | 原则 | 体现 |
| --- | --- | --- |
| 1 | 决策与传输分离 | `router` 只负责「该问什么、怎么走」，`judge` 只负责「问一次，拿回概率」。换模型 = 换一个 judge 实现 |
| 2 | 候选必须自解释 | 发给模型的每个候选都带 `title / desc / tags / childCount`，模型不需要额外查库 |
| 3 | 停与选同级 | 「就是这条」和「都不合适」都是**选项**，不是异常分支 |
| 4 | 预算优先 | 递归有硬预算（层数 / 调用数 / 耗时），超预算立即返回当前最优 + `truncated` |
| 5 | 永远有退路 | 任何 judge 失败 → 回落 `entry search`，结果形状不变，只多一个 `fallback` 字段 |
| 6 | 出站可审计 | `--dry-run` 打印完整出站 payload；开启外发需要显式设置 |
| 7 | 能力只写在 action 里 | 新模块 `route` 的 `actions[]` 同时声明 `cli` 与 `http`，面板不另写 `/api` |

## 二、模块拆分

```
src/modules/route/
├── index.ts        # action 声明：entry route（cli + http）
├── service.ts      # 门面：re-export，保持导出名集合稳定
├── router.ts       # 目录树自递归（beam search）+ 预算控制 + 结果组装
├── judge.ts        # 决策模型适配层：决定用哪个 backend，统一成 judge(prompt, options) → 概率
├── backends/
│   ├── jev.ts      # 托管 Jev（fetch，未核实 schema，见 §四-D1）
│   ├── local.ts    # 本地 OpenAI 兼容端点（JEV-27B / JEV-9B / 任意 chat 模型）
│   └── heuristic.ts# 无网络兜底：desc/title/tag 的关键词打分
└── prompt.ts       # 候选 → 决策请求的序列化（唯一实现，dry-run 打印的就是它）
```

**为什么是独立模块而不是塞进 `entries/`**：

- `eslint.config.js` 的 `SIBLING_MODULES` 从 `src/modules/` 目录派生，模块之间禁止互相 import。`route` 需要读条目树（`core/tree.ts`）与条目（`core/store.ts`），这些都在 `core/`，合法。
- `entries/` 已有 10 个文件，`crud.ts` 454 行、`index.ts` 505 行；再塞一个递归搜索引擎会直接顶到 600 行提醒线。
- `route` 依赖 `../settings/service.js` 读「外发开关 / 后端选择」是允许的（settings 是唯一豁免的基础模块）。

**不改动的文件**：`src/modules/entries/search.ts` 的 `EntrySearchHit` 形状保持原样（agent 已在用）；`core/tree.ts` 只读复用。

## 三、数据流（关键场景）

### 场景 A：`nx-sk entry route "上次那个部署用的 docker compose 放哪了"`

```
CLI/HTTP
  → applySpec（flags: q, from, backend, max-depth, beam, min-prob, dry-run, json）
  → route.service.routeEntry(ctx)
      1. loadStore()                      # core/store.ts
      2. 构建候选树（从 from 或根开始）
      3. router.walk(store, tree, q, judge)
           for depth in 0..maxDepth:
             for each beam node:
               options = 子条目们 + [SELF, STOP]        # 见 §四-D2
               probs   = judge.ask(query, options)      # 一次调用
               按 probs 取 topK 进下一层束
               若 SELF 概率 ≥ minProb → 记为「命中」并剪掉该分支的继续展开
               若 STOP 概率最高 → 该分支终止
           → 命中集合按「路径累计概率」排序
      4. 组装结果：hits[]（id/title/path/desc/prob/why）+ 走过的层数 + 调用数
  → render（CLI 文本） / JSON（--json 或 HTTP）
```

### 场景 B：没有 key / 关闭外发

```
judge.backend = 'heuristic'（或 'off'）
  → 不构造任何出站请求
  → 直接用 desc/title/tag 与 q 的词重叠打分，跑同一套 router（judge 换成纯函数）
  → 结果里 backend: 'heuristic', fallback: false（这是正常模式，不是降级）
```

### 场景 C：judge 抛错 / 超时

```
router 捕获 → 中止递归 → 用已走到的当前最优做 hits
  → 再跑一次 entry search(q) 合并
  → 结果：fallback: true, fallbackReason: 'timeout' | 'http-500' | 'bad-shape'
```

## 四、关键决策（含选型说明）

### D1 · 决策模型适配层先定接口，不定 schema

**结论**：定义 `Judge` 接口，Jev 只是其中一个实现；**不把 Jev 的请求/响应形状写死在 router 里**。

```ts
export interface RouteCandidate {
  ref: string;          // 'e_xxx' | 'SELF' | 'STOP'
  title: string;
  desc: string;
  tags: string[];
  childCount: number;
}

export interface Judge {
  readonly name: 'jev' | 'local' | 'heuristic';
  /** probability = 校准概率（和为 1）；score = 相对打分（不必和为 1，阈值语义不同，见 D4）。 */
  readonly kind: 'probability' | 'score';
  /** 返回与 options 等长的概率/分数（probability 型由实现负责归一）。 */
  ask(query: string, options: RouteCandidate[], signal?: AbortSignal): Promise<number[]>;
}
```

**理由**：本次调研中 `openrouter.ai/docs/guides/community/jev`、`jevmodel.net/docs`、`raw.githubusercontent.com/.../jev-api.md` 三个来源的抓取全部被网络策略拦下，只有检索摘要（Choice / Noul / Score / Box、`jev-1.14`、$0.042/M input、~0.18s 中位延迟、Choice 上限 255 选项）。**这些数字与字段名都未核实**。把 schema 写死进设计，等真接入时必然返工，而且会把「未核实」悄悄变成「事实」。

**备选**：
- 直接写 Jev HTTP 调用 —— 返工风险高，且未核实的 schema 会在文档里变成假事实。
- 只支持 OpenAI 兼容 —— 会丢掉 Jev 的核心价值（概率 + 低延迟 + 便宜），但**作为 `local.ts` 的实现路径是必须的**。

### D2 · 每层三个固定选项：候选 + SELF + STOP

**结论**：每层发给模型的选项集 = 该层子条目 + 两个哨兵：

| ref | 含义 |
| --- | --- |
| `SELF` | 当前这条就是答案 |
| `STOP` | 这一支都不合适，别再往下走 |

**理由**：Jev 的 Choice 被第三方审计指出「无信息时给 0.83–0.93 的过度自信」（`zenodo.org/records/23179064`）。如果候选集里只有「真的候选」，模型**必须**选一个，再低的匹配度也会被压成高概率。显式给出 `STOP` 才有机会让「都不合适」拿到概率质量。

**代价**：`STOP` 也可能被滥用（模型偷懒就选 STOP）。缓解：`STOP` 与候选一起参与阈值判定，且 STOP 概率高时结果里明确写「这一支没有匹配，建议在 X 下新建」。

**备选**：
- 两阶段（先判「有没有」，再判「是哪个」）—— 调用数翻倍，且第一阶段同样有过度自信问题。
- 用 Noul 问「这个子树里有没有」—— 更符合语义，但 Noul 是 yes/no 概率，无法同时给出「是哪个」，仍要第二次调用。**若实测 STOP 不可靠，这是首选替代**。

### D3 · 束搜索（beam）而不是单路径贪心

**结论**：束宽默认 3，`--beam` 可调（1–8）。

**理由**：目录树里存在「名字很像但用途不同」的兄弟节点（例如「部署」下同时有 `docker` 和 `k8s`）。单路径贪心在父层选错一次，后面所有层都在错误的子树里做无用功，最终返回一个自信的错误答案。束宽 3 的代价是调用数 ×3，但可以靠 D4 的提前停止抵消。

**预算**（默认值，全部可调）：

| 预算 | 默认 | 作用 |
| --- | --- | --- |
| `max-depth` | 8 | 硬性层数上限，防环（`core/tree.ts` 已有 64 层防护，这里更保守） |
| `beam` | 3 | 每层保留的分支数 |
| `max-calls` | 24 | 单次 route 的模型调用上限；超了立刻返回当前最优 |
| `min-prob` | 0.6 | 某一层某候选概率 ≥ 此值 → 该分支判定为「命中」，不再展开 |
| `timeout` | 8000ms | 单次 judge 调用超时 |

### D4 · 提前停止：概率够高就剪枝

**结论**：某分支在某层拿到 `p ≥ min-prob` 的候选，就把这条分支标为命中，不再往下展开。

**理由**：H3。目录树通常「上面宽、下面窄」，真正的命中往往在 2–3 层内就出现高概率。没有提前停止时，束搜索的调用数 ≈ 深度 × 宽度 × 束宽；有了它，常见路径 ≈ 深度。

**风险**：`min-prob` 设太低会把「大概像」当成「就是它」。默认 0.6 偏保守，需要实测校准；结果里始终带概率，让人能看出「0.62 命中」和「0.97 命中」的区别。

> **阈值只对概率型后端成立**：`heuristic` 后端算的是关键词重叠分，**不是校准概率**，`min-prob` 对它没有意义。它的停止规则单独定义：`top1 - top2 ≥ margin`（默认 0.25）才算命中，否则继续展开到 `max-depth`。`Judge` 接口因此要带 `kind: 'probability' | 'score'`，由 `router` 选对应的停止规则——不要用一个阈值套两种语义。

### D5 · desc 缺失时的回退信号 + 显式低置信

**结论**：候选的判别文本按此顺序拼：

```
标题 + " —— " + (desc || '（未写说明）') + " #" + tags.join(' #') + " · N 个子条目"
```

结果里额外返回：

- `lowConfidence: true` —— 命中链路上任意一层有候选缺 desc
- `missingDesc: [{id, title}]` —— 沿途遇到的缺 desc 候选（让人知道该补哪几条）

**理由**：`desc` 是自由文本、默认空串（`src/core/store-shape.ts:142`、`src/core/db/repo.ts:135`）。已有的 `entry list --missing-desc`（`src/modules/entries/crud.ts:56`）说明「没写 desc」是已知的普遍状态。不能因为缺 desc 就拒绝工作，但也不能假装依据充分。

**前置动作（不写进 route，写进文档）**：跑一次 `nx-sk entry list --missing-desc --json` 看覆盖率。**本次设计没有在真实库上跑这条命令**——真实 store 含个人信息，不拉进对话。

### D6 · 密钥只从环境变量读

**结论**：`NXSK_JEV_API_KEY` / `NXSK_JEV_BASE_URL`；本地后端用 `NXSK_LOCAL_BASE_URL` + `NXSK_LOCAL_MODEL`。

**理由**：settings 是明文存的（`src/modules/settings/service.ts` 的 `SCHEMA` + db 的 settings 行），且会出现在 `setting get`、`/api/bootstrap`、面板设置页。把 API key 放进去等于把它渲染到界面上和 bootstrap 响应里。

**备选**：复用现有 `key *` 命令（`src/modules/entries/ledger.ts`）的密文存储。**这是更好的长期方案**，但需要 `route` 依赖 `entries` 模块（被 eslint 禁止）。折中：先读环境变量，等 `core/` 出一个「按名字取密钥」的下沉函数再迁移。

### D7 · 外发默认关闭 + 出站可审计

**结论**：新增设置 `routeBackend: 'off' | 'heuristic' | 'jev' | 'local'`，默认 `'off'`。`'off'` 时 `entry route` 直接报错并提示怎么开（不是静默降级——用户敲了这个命令，就该知道它为什么不能用）。

**理由**：`README.md:266` 明确把「交给第三方」列为三个不安全出口之一。默认开启等于擅自改变产品的安全边界。

**审计**：`--dry-run` 打印**完整出站 payload**（序列化后的 query + 所有候选的 title/desc/tags/childCount），不打印 key。

### D8 · 缓存键 = (query, 树版本, 后端)

**结论**：内存级 LRU，键为 `query + '|' + 树的 (id, updatedAt) 摘要 + backend`。不落盘。

**理由**：测试要能离线跑；同一次会话里反复 route 同一句话是常见操作（agent 重试）。树变了（任何条目增删改）缓存自然失效。

**备选**：落盘缓存 —— 会把「哪些 query 被搜过」写进磁盘，属于额外的隐私面，不做。

### D9 · 面板入口：先不做，接口先留

**结论**：v1 只在 CLI / HTTP 暴露。`/api/entries/route` 存在，但面板不加 tab。

**理由**：这是给 agent 的定位能力；面板里已经有左侧树搜索，加第二个搜索框会让人分不清用哪个。接口先通，等真有人要在面板用再加（那时是纯前端工作，不涉及后端改动）。

## 五、接口 / 代码骨架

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
        backend: { type: 'string', enum: ['off', 'heuristic', 'jev', 'local'], hint: '覆盖设置里的 routeBackend' },
        'max-depth': { type: 'number', default: 8 },
        beam: { type: 'number', default: 3, hint: '每层保留几条分支（1–8）' },
        'min-prob': { type: 'number', default: 0.6, hint: '概率达到多少就判定命中并停止展开' },
        'max-calls': { type: 'number', default: 24 },
        'dry-run': { type: 'boolean', hint: '只打印出站 payload，不真的发请求' },
      },
      run: (ctx) => service.routeEntry(ctx),
      render: (d) => service.renderRoute(d),
    },
  ],
};
```

> `readOnly` 注意：这条命令走 `GET` 且只读，一致性检查对「写命令必须声明 --dry-run」的要求不适用；但 `--dry-run` 在这里是**审计**语义（打印出站 payload），保留。
>
> **路由遮蔽风险**：`GET /api/entries/route` 与已有的 `GET /api/entries/:ref`（`entry.get`）同段数、同前缀，能正确命中只依赖 `src/runtime/spec.ts:211` 的 `compareRoutes`「字面量段优先」。不要「顺手」把那个排序改成声明顺序，否则 `route` 会被当成一个叫 `route` 的条目 ref。

### 结果形状

```ts
interface RouteResult {
  status: 'ok';
  q: string;
  backend: 'off' | 'heuristic' | 'jev' | 'local';
  hits: Array<{
    id: string;
    title: string;
    desc: string;
    /** 根 → 命中条目的标题链 */
    path: string[];
    /** 路径累计概率（各层所选概率之积） */
    score: number;
    /** 逐层决策，用于解释 */
    steps: Array<{ depth: number; picked: string; p: number; runnerUp?: string; runnerUpP?: number }>;
  }>;
  /** 走过的层数与实际模型调用数 */
  cost: { depth: number; calls: number; ms: number };
  lowConfidence: boolean;
  missingDesc: Array<{ id: string; title: string }>;
  truncated: boolean;
  fallback?: { reason: string; searchTotal: number };
}
```

### 递归骨架（`router.ts`）

```ts
export async function walk(store: Store, opts: RouteOptions, judge: Judge): Promise<RouteResult> {
  const beam: Array<{ node: StoreEntry | null; p: number; steps: Step[] }> = [{ node: startNode, p: 1, steps: [] }];
  const hits: Hit[] = [];
  let calls = 0;
  for (let depth = 0; depth < opts.maxDepth && beam.length; depth++) {
    const next: typeof beam = [];
    for (const branch of beam) {
      if (calls >= opts.maxCalls) break;
      const kids = childrenOf(store, branch.node?.id ?? null);
      if (!kids.length) continue;
      const options = [...kids.map(toCandidate), SELF, STOP];
      const probs = await judge.ask(opts.q, options, opts.signal);
      calls++;
      // 命中判定：SELF 概率够高 → 记为命中
      const selfP = probs[options.findIndex((o) => o.ref === 'SELF')];
      if (selfP >= opts.minProb) { hits.push(toHit(branch, selfP)); continue; }
      // 展开 topK 子条目
      for (const [i, kid] of kids.entries()) {
        if (probs[i] >= opts.minProb) hits.push(toHit({ ...branch, node: kid, p: branch.p * probs[i] }, probs[i]));
        else next.push({ node: kid, p: branch.p * probs[i], steps: [...branch.steps, stepOf(depth, kid, probs, i)] });
      }
    }
    beam = next.sort((a, b) => b.p - a.p).slice(0, opts.beam);
  }
  return assemble(hits, calls);
}
```

## 六、职责边界

| 关注点 | 归谁 |
| --- | --- |
| 「这一层问什么、选谁、何时停」 | `router.ts` |
| 「怎么把一次判断变成一次网络/本地调用」 | `backends/*` |
| 「候选文本怎么拼」 | `prompt.ts`（唯一实现，dry-run 复用它） |
| 「外发开不开、用哪个后端」 | `settings`（`routeBackend`）+ `judge.ts` 读它 |
| 「条目树长什么样」 | `core/tree.ts`（不改） |
| 「条目 desc 从哪来」 | `core/store.ts` / `core/db/repo.ts`（不改） |
| 「没有匹配时建议新建」 | `render` 层文案，不参与决策 |

**不做的事**：`route` 不写 store、不改条目、不建条目。它只读。

## 七、改动范围（影响面）

| 模块 | 现状 | 改后 | 影响 |
| --- | --- | --- | --- |
| `src/modules/route/` | 不存在 | 新增 7 个文件（最大 `router.ts` 预计 ~250 行） | 新模块，`loadModules()` 自动装载 |
| `src/runtime/registry.ts` | 目录即声明 | 不改 | 新模块自动进命令表 |
| `src/modules/settings/service.ts` | 7 个设置项 | 加 `routeBackend`（枚举） | `SETTING_KEYS` + `SCHEMA` 各加一行 |
| `src/core/store-shape.ts` | `defaultSettings()` 7 项 | 加 `routeBackend: 'off'` | 老库读一次自动补 |
| `src/modules/entries/search.ts` | 扁平搜索 | 不改 | 作为 fallback 复用 |
| `assets/nx-sk/references/` | 16 篇 | 新增 `A16-按需求定位条目.md` | 用户向文档 |
| `CHANGELOG.md` | — | 加一条 | 用户可见行为变化 |

## 八、迁移 / 实施路径

| 步 | 内容 | 可独立验收 |
| --- | --- | --- |
| S1 | `heuristic` 后端 + `router` + action 骨架，**不接任何网络** | `entry route --backend heuristic` 在临时 HOME 里能返回带路径的 hits；`--json` 形状稳定 |
| S2 | 设置项 `routeBackend` + `off` 语义 + `--dry-run` 打印 payload | `routeBackend=off` 时命令明确报错；`--dry-run` 打印的 payload 与 `prompt.ts` 一致 |
| S3 | `local` 后端（OpenAI 兼容，读环境变量） | 用本地模型或 mock server 跑通；超时/500 时回落 `entry search` 且 `fallback.reason` 正确 |
| S4 | `jev` 后端（等官方 schema 核实后） | 同一套 `Judge` 接口，只换 backend；对比 heuristic 与 jev 的命中率 |
| S5 | 文档 + CHANGELOG | `assets/nx-sk/references/A16-*.md` 与实现一致 |

**S1 就能独立产生价值**：纯本地的 desc 关键词打分 + 逐层递归，已经比现在的 `entry search` 更懂层级。

## 九、验收标准

| # | 验证项 | 方法 |
| --- | --- | --- |
| 1 | 模块装载自检通过 | `node --test tests/unit/consistency.test.mjs`（模块目录 ↔ 后端注册表 ↔ 前端 VIEWS ↔ 视图里的 /api 四张表） |
| 2 | 一致性：route 视图里不出现未声明的 `/api` | 同上；v1 不加面板视图，应为空 |
| 3 | `--dry-run` 不外发 | mock server 断言 0 次请求；stdout 含完整 payload |
| 4 | `routeBackend=off` 明确失败 | 退出码非 0，错误信息含「如何开启」 |
| 5 | 超时降级 | mock server 延迟 > timeout，断言 `fallback.reason === 'timeout'` 且 `hits` 非空（来自 `entry search`） |
| 6 | 环安全 | 构造 A→B→A 的坏数据（`parent` 成环），断言不无限递归（`core/tree.ts` 的 `childrenOf` 已按 parent 过滤，但 `router` 仍需自己的深度上限） |
| 7 | desc 缺失标注 | 临时 HOME 建两条无 desc 条目，断言 `lowConfidence === true` 且 `missingDesc` 含这两条 |
| 8 | 行数预算 | `npx eslint .` 不出现 line-budget 报错 |
| 9 | 全量门禁 | `npx eslint . && npx vite build && node --test && node tests/smoke.mjs` 全绿 |

## 十、待用户拍板的决策

| # | 决策 | 推荐 |
| --- | --- | --- |
| 1 | 云端 Jev / 本地模型 / 只用启发式 | **先 S1 启发式 + S3 本地**，云端留接口但默认关。理由：隐私边界是 README 写死的承诺，先证明能力再谈外发 |
| 2 | 外发时只发 title + desc，还是也发 tag / 字段标签 | **title + desc + tag**，不发字段标签（字段标签泄露结构信息更多，收益边际） |
| 3 | 「都不合适」时返回什么 | **返回最近的祖先 + 提示在它下面新建**，而不是空结果。空结果对 agent 没有行动价值 |
| 4 | 面板要不要入口 | **v1 不做**，只留 `/api/entries/route` |
| 5 | Jev 官方 API 文档 | 需要用户提供（本次三个来源全部被网络策略拦截，schema 未核实） |

## 十一、参考

**本仓库现状（本次实际读过的代码）**

- `src/modules/entries/search.ts:33` —— `EntrySearchHit` 无 `desc`、无层级，只有 `id/title/tags/parent/sort/updatedAt/fields`
- `src/modules/entries/search.ts:59-66` —— 搜索是 `hay.join('\n').includes(needle)` 的扁平匹配
- `src/core/tree.ts:12` `childrenOf` / `:19` `ancestorsOf` / `:35` `subtreeOf` / `:56` `wouldCycle` —— 递归要用的全部原语，已存在
- `src/core/store-shape.ts:142` —— `desc: String(raw.desc ?? '')`
- `src/core/db/repo.ts:134-135` —— `entries.description` 列，注释「v10：一句话说明（desc）；旧库刚加列时全是空串」
- `src/core/default-entry.ts:160` —— `status` 提示词里 desc 的用法：`—— ${e.desc}` / `—— （未写说明）`
- `src/core/default-entry.ts:196` —— 统计「其中 N 条还没写 desc」并给出 `entry list --missing-desc`
- `src/modules/entries/crud.ts:56` —— `missingDesc ? out.filter((e) => !e.desc) : out`
- `src/modules/tree/service.ts:37` —— `entry context` 返回 `desc`
- `src/modules/settings/service.ts` —— `SETTING_KEYS` / `SCHEMA` / `coerceSetting`：settings 明文存
- `src/runtime/spec.ts:167` —— `applySpec` 的强转与 required 校验（新 action 的 flag 语义来源）
- `src/runtime/registry.ts:47` —— `selfCheckActions`：id / CLI 路径 / HTTP 路由三张表去重
- `eslint.config.js:49` —— `SIBLING_MODULES` 从目录派生，模块间禁止互相 import（`:108` 是那条限制）
- `README.md:266-268` —— 三个不安全出口：推送 git / 打进日志或交给第三方 / 导出包外发

**外部资料（本次检索到的摘要，均未核实原文）**

- `jev-1.14`（2026-10-14）与 `jev-latest` 别名 —— OpenRouter 文档、thejevai.com
- Choice / Noul / Score / Box 四个原语；Choice 上限 255 选项 —— jevmodel.net/docs
- Scale AI：Jev 1.14 ECE = 0.019 —— `labs.scale.com/blog/to-jev-or-not-to-jev`
- Sentient Index 预注册检验：ECE 0.045（门槛 0.05），「无定论」 —— `zenodo.org/records/23287930`
- 校准审计：Choice 无信息时给 0.83–0.93 —— `zenodo.org/records/23179064`
- 「作为 agent 控制器增加成本未提升成功率」 —— `arXiv:2610.24649`
- 开源 JEV-27B / JEV-27B-VL —— `huggingface.co/autotrust/JEV-27B-VL`

> ⚠️ 上述外部条目的版本号、价格、延迟、字段名全部来自搜索摘要，**没有一份官方文档被成功抓取**。S4 之前必须以官方文档为准复核。
