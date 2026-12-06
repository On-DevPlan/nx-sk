---
name: dev-nxsk
description: nx-sk 的开发知识库（仓库 D:/a_js/js_proj/nx-sk）。讲清「条目模板/分组/字段/条目」的概念与数据模型、模块与 action 的工程契约与扩展方式，以及正文块版式（react-grid-layout）的拖拽实现、解耦与保存链。当要改 nx-sk 的数据形状或 store、加模块 / action / 面板 tab / 字段类型、调块布局与拖拽手感、排查「面板与 CLI 不一致」「改了字段不生效」「版式拖不动」时才用；不适用于只查数据怎么填（那是 assets/nx-sk 这个用户向 skill 的职责）。
---

# dev-nxsk — nx-sk 开发知识库

> **本 skill 仅适用于 nx-sk**（仓库根 `D:/a_js/js_proj/nx-sk`，Node ≥ 18.17，ESM，React 18 + Vite 6）。
> 下面所有路径都是仓库内的真实路径（相对仓库根），模块名、action id、字段类型都是真实值——
> 不要把它们当成占位符套到别的项目上。

## 这个项目一句话

**本机个人资源管理器**：按「条目模板 → 分组 → 字段 → 条目」存个人信息与凭据，其中
**分组本身就是一种字段**（`type: 'group'`，`keys` 引用成员，schema v6 起 `groups` 表已删）；
**CLI 与 Web 面板是同一套业务**（同一份 action 声明同时编译出命令行与 HTTP 路由），
敏感字段密文落盘（AES-256-GCM），正文用块面板（一个分组 = 一块面板、一个字段 = 一个块）。

## 触发条件

- 要改**数据形状 / store 结构 / 字段类型 / 版式 JSON**
- 要加**模块 / action / 面板 tab / CLI 命令**
- 要动**正文块布局、拖拽、宽度调整、内容驱动高度**
- 排查这些现象：「面板和 CLI 行为不一致」「改完字段保存不上」「新增字段面板不显示」
  「版式拖不动 / 拖拽卡手」「一致性测试红了」「加模块后启动就崩」

## 序列总览

| 序列 | 回答什么 | 成员 |
| --- | --- | --- |
| **A · 项目本身** | 这个项目是什么、代码怎么分层、往哪儿加东西 | [[A01-概念与数据模型]] · [[A02-模块与工程契约]] · [[A03-扩展方式]] |
| **B · 正文与拖拽** | 块版式与拖拽怎么实现、怎么加一个新字段类型 | [[B01-拖拽与版式实现]] · [[B03-字段扩展SOP]]（现行） · [[B02-扩展新字段类型]]（0.27 及以前的旧链路） |

## 路由表（先按信号选 ref）

| 你要做的事 / 看到的信号 | 读 |
| --- | --- |
| 「条目模板 / 分组 / 字段 / 条目 / values 是什么关系」「存储长什么样（分组就是字段）」「改了字段为什么不生效」 | [[A01-概念与数据模型]] |
| 「action 怎么声明」「为什么加了模块启动就崩」「面板 tab 从哪来」「一致性测试红了」 | [[A02-模块与工程契约]] |
| 「加一条 CLI 命令」「加一个面板页」「加一次 store 版本迁移」 | [[A03-扩展方式]] |
| 「块怎么排的」「高度为什么跟内容」「版式存在哪」「拖拽为什么这样设计 / 卡手」 | [[B01-拖拽与版式实现]] |
| 「加一个字段类型」「新控件怎么接进来」「type 加完启动就崩 / 面板退化成文本框 / 敏感值明文落盘」 | [[B03-字段扩展SOP]] |
| 「0.27 及以前的字段链路长什么样」（历史对照，路径已过时） | [[B02-扩展新字段类型]] |

## 开工前先跑这三条

```bash
cd D:/a_js/js_proj/nx-sk
node bin/nx-sk.mjs bootstrap --json          # 版本 / 存储路径 / 条目模板 / 命令表（零知识起手）
node bin/nx-sk.mjs template dump <条目模板> --json # 字段字典 + 条目 + 已对齐的版式
node --test && node tests/smoke.mjs           # 单测 + 端到端冒烟（都是临时 HOME，不碰真实数据）
```

改动前的完整门禁（提交前必须全绿）：

```bash
npx eslint . && npx vite build && node --test && node tests/smoke.mjs
```

## 五条硬约束（违反必红）

1. **能力只写在 action 里**：`src/modules/<id>/index.js` 的 `actions[]` 同时声明 `cli` 与 `http`，
   CLI 与面板共用同一份 `run`/`render`。**不许在 `view.jsx` 里另写一套 `/api` 调用去干 action 没做的事**——
   `tests/unit/consistency.test.mjs` 会核对视图里出现的 `/api` 字面量都能反查到 action。
2. **结构是数据**：分组、字段字典、版式都是 store 里的数据，改它们一律走 `template update` 那批 action；
   前端不许硬编码「某个条目模板有某个字段」。
3. **归一化收口在 `src/core/store-shape.ts`**：任何新字段/新结构都要在这里被读时修正（老数据必须能读），
   而不是让各页面各自兜底。结构树的层级规则只有一份实现：`src/shared/defTree.ts`（`normalizeDefTree`）。
4. **测试门禁**：`consistency.test.mjs` 钉死「模块目录 ↔ 后端注册表 ↔ 前端 VIEWS ↔ 视图里的 /api」四张表，
   并禁止面板源码里出现 emoji（注释里也不行）。
5. **单文件行数预算**：`eslint-rules/line-budget.js` 按三档卡（600 提醒 / 800 要审批 / 1000 硬上限），
   白名单在 `eslint-line-budget.json`。
   - 新文件**超过 600 行**就会出 warning，超过 800 行**直接报错**（除非在 `approved` 里登记理由）。
   - `deferred` 是给 >1000 的**存量**文件的过渡豁免，拆完必须删掉那条记录。
   - `tests/unit/line-budget.test.mjs` 会断言名单没过期（文件改名/已合规却还登记着 → 单测变红）。
   - **不要为了过 lint 机械拆文件**——按职责边界拆（子域 / 子组件），别按行数切。

## 检查清单（收尾自查）

- [ ] 改动落在 action 层，CLI 能做的面板也能做（反之亦然）
- [ ] 数据形状变了 → `src/core/store-shape.ts` 的 `normalizeSection` 已收口（v6 起分组也是字段）
- [ ] 新模块/新视图已在 `src/runtime/registry.js` 与 `src/web/frontend/registry.js` 两处登记
- [ ] `npx eslint . && npx vite build && node --test && node tests/smoke.mjs` 全绿
- [ ] 用户可见行为变了 → 同步 `CHANGELOG.md` 与 `assets/nx-sk/references/*.md`（后者是用户向文档）
- [ ] 新增/修改的模块没有跨模块 `import`（只能依赖 `core/`、`shared/`、`../settings/service.js`）
- [ ] 新文件没超 600 行；超了先问「能不能按职责拆」，别直接登记白名单

## pitfalls（真实踩过的坑）

- **「组」不是第二份结构（0.42 之后）**：`template.groups[]` 与 `field.group` 都已退役——组是
  `type:'group'` 的字段，归属只住在它的 `keys` 里。看到任何代码还在写 `groups` 数组或给字段挂
  `group` 键，那都是漏改（读出口的派生 `group` 除外，它不落盘）。
  组 key 与字段 key 共用命名空间，撞名会让成员字段被去重丢掉——模板/迁移用 `freeGroupKey()` 改名。
- **`validateFieldDef` 是白名单，早 `return` 等于关掉所有类型校验**：重构时把 `return` 插到前半段，
  `table` / `entrylist` 的列校验整段失效，表现是「非法定义静默存进库」。改它之后必须跑
  `node --test tests/unit/table.test.mjs`（有一批「Missing expected exception」专门抓这个）。
- **巡检类定时任务必须只读，禁止写仓库**：2026-11-09 一个定时巡检会话越权直接改工作树（批量改名、注入 `@ts-nocheck`、跑 build），与人工批次的改动互相覆盖。定时任务只允许读与汇报；需要改代码时只能出建议或走独立分支。
- **带 `@ts-nocheck` 的文件不进类型检查，会让 typecheck 假绿**：同一事故中 20 个文件首行被批量注入 `// @ts-nocheck`，`tsc -b` 直接显示通过。批量改名/迁移后必须 `grep -r "@ts-nocheck" src bin tests` 复核（应为 0），并用 `git status --porcelain` 与文件 mtime 快照确认没有非自身写入。


