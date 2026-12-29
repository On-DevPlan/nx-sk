# 字段架构与命名（一个字段类型 = 三层同名目录）

> **v15（2026-12-06，任务 #86）：条目模板已整体删除。** 下文出现「模板 / 栏目」的行是历史形状，
> 现在的唯一容器是条目：字段台账与结构行（`entry_fields`）都在条目自己身上；新建条目可空白
> 或从现有条目复制结构。以 `docs/doc-mode.md` 与代码当前形状为准。

> 这份文档回答两个问题：**「字段」这件事由哪些零件组成、每个零件叫什么」**，
> 以及**「我要改/加一个字段类型时，代码该放哪」**。
>
> 结论先给：**一个字段类型 = 三层同名目录**，目录名永远等于该类型 manifest 自己声明的 `type`。
> **每个类型自己声明自己的注册，运行时自动发现（#203）**：
> - `shared/fields/<type>/manifest.ts`：导出 `manifest: FieldManifest`，模块求值时调用 `registerFieldManifest(manifest)` 自注册；
>   长描述从随包手册 B 篇（`reference: 'Bxx-…'`）或本目录 `long-description.md` 经 `pnpm run gen:describe` 生成到同目录 `description.generated.ts`；
> - `core/fields/<type>/index.ts`：顶部 import 自己的 shared manifest，再用 `defineBehavior(...)` 导出 `behavior` + `seal`；
> - `web/frontend/components/fields/<type>/manifest.tsx`：`ui: FieldUiManifest`（`type` / Control / 文档 / 能力 / 字形 / 计数 / 菜单），
>   有自有 CSS 也在本文件里 import；`index.tsx` 是控件。
>
> 发现层只做「扫描目录 + import + 校验」，不再有按类型的中央 import 清单或类型数组：
> - Node：`src/core/fields/registry.ts` 顶层 `await` 扫描 `shared/fields/*/manifest.ts` + `description.generated.ts`、
>   `core/fields/*/index.ts`（动态 import），把共享规格注册表 / 长描述 / 行为 / 封装拼起来；
> - 浏览器：`src/web/frontend/components/fields/uiManifest.ts` 用 Vite `import.meta.glob` 自动发现
>   `shared/fields/*/manifest.ts`（触发浏览器端自注册）与 `./*/manifest.tsx`（装配 `FIELD_UI`）。
>   manifest 只 eager 声明元数据（type / caps / glyph / 计数 / 菜单），控件与 doc 实现经 `lazyControl`
>   动态 import 按类型拆 chunk（#204，避免字段实现与大依赖全部压进入口 chunk）。
>   第三方依赖另由 `vite.config.js` 的 `manualChunks` 按能力域（react / antd / a2ui / 编辑器 / 图表…）分包，构建保持零大 chunk 警告。
>
> `FIELD_TYPES` / `FIELD_MANIFESTS` / `FIELD_TYPE_LABELS` / `FIELD_DETECTORS` / `FIELD_BEHAVIOR` /
> `FIELD_SEAL` / `FIELD_UI` 都是发现后派生的 live 表（`Record<string, …>`，键是开放类型 id `FieldType = string`）。
> 编译期 `Record<FieldType, …>` 穷举兜底改为**启动期自检 `assertFieldRegistry()` + 结构测试**：
> 目录缺层、目录名与 manifest `type` 不一致、缺 `behavior` / `seal` / 长描述、`order` 冲突都会当场报错。
> 结构一致性由 `tests/unit/field-structure.test.mjs` 等钉住（目录缺一个、目录外长出散件、
> shared 层混进 Node 依赖，都会当场变红）。

---

## 0. 一张图看懂

```
                        ┌──────────────────────────────┐
   词汇表 / 契约（开放）  │ src/shared/fields/types.ts   │  FieldType / FieldDef / FieldManifest / 钩子契约
                        └──────────────┬───────────────┘
                                       │ 一个 type 一个目录（目录名 = manifest.type）
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
┌───────────────────┐        ┌──────────────────────┐        ┌────────────────────────────┐
│ shared 层：规格    │        │ core 层：行为 + 封装  │        │ web 层：控件 + 面板知识     │
│ shared/fields/    │        │ core/fields/<type>/  │        │ components/fields/<type>/   │
│   <type>/         │        │   index.ts → defineBehavior│  │   index.tsx → Control       │
│   manifest.ts     │        │   seal.ts → seal（按需）│      │   manifest.tsx → ui（全部知识）│
│   description.generated.ts     │                        │   panel/ library/ doc.ts …  │
└───────────────────┘        └──────────────────────┘        └────────────────────────────┘
                                       │                              │
                 发现层只做自动发现（不再有中央 import 清单 / 类型数组）：
                 shared/fields/spec.ts 零依赖自注册表 registerFieldManifest → live FIELD_TYPES / FIELD_MANIFESTS / FIELD_TYPE_LABELS / FIELD_DETECTORS
                 core/fields/registry.ts（Node：扫描目录 + 动态 import）装配 FIELD_BEHAVIOR / FIELD_SEAL（live 容器 behavior-state.ts）
                 web 的 uiManifest.ts（Vite import.meta.glob）自动装配 FIELD_UI → fields/index.ts 与 doc.ts 机械派生
```

三个「同一套文件约定」的落点：

| 层 | 目录 | 入口文件 | 必须导出 | 依赖约束 |
| --- | --- | --- | --- | --- |
| 规格 | `src/shared/fields/<type>/` | `manifest.ts` + `description.generated.ts` | `manifest: FieldManifest`（自己声明 `type` / `order` / 标签 / 短描述 / 场景 / 读命令 / detect；末尾 `registerFieldManifest(manifest)` 自注册） | **零 Node 依赖**（浏览器要打包） |
| 行为 | `src/core/fields/<type>/` | `index.ts` | `defineBehavior(...)` 产出的 `behavior` + `seal` | 可依赖 `core/**`；不得依赖 modules / runtime / web |
| 封装 | `src/core/fields/<type>/` | `seal.ts`（只有需要时） | `seal: SealHook \| null` | 同上；可以碰 vault 密钥 |
| 控件 + 面板知识 | `src/web/frontend/components/fields/<type>/` | `index.tsx` + `manifest.tsx` | `Control`；`ui: FieldUiManifest`（`type` + Control/doc/caps/glyph/listCount/menuExtras） | **不得 import `core/**`、`node:*`**；只能走 HTTP |

> 规格层现在**每个类型都有**（27 个同名目录）：标量字段也有 `manifest.ts`（标签 / 长描述 /
> 推断 detector / `scenario: null`），不再「可选省略」。
> 跨端纯逻辑（表格计算、快捷键解析、grill 文档、md 行内解析、ext 版式归一）当然仍**必须**落在 shared ——
> 两份实现必然漂移成「面板算出来的合计和 CLI 打出来的不一样」。

---

## 1. 概念构成：从「栏目」到「一格值」

自上而下，每一层只回答一个问题。**名字就是代码里的名字**，不要另外发明同义词。

| 概念 | 代码里的名字 | 一句话 | 住在哪 |
| --- | --- | --- | --- |
| 栏目 / 条目模板 | `Template`（旧称 section） | **结构**：持有字段台账与默认版式；只负责新建条目时的初始化，不拥有条目 | `store.templates` |
| 字段类型 | `FieldType` / `FIELD_TYPES` | **类型 id**：`FieldType = string`（开放）；`FIELD_TYPES` 是各 manifest 自注册后按 `order` 派生的清单（当前 27 种，顺序是可见行为） | 契约在 `src/shared/fields/types.ts`；派生表在 `src/shared/fields/spec.ts`；各类型声明在 `src/shared/fields/<type>/manifest.ts` |
| 字段定义 | `FieldDef` | 台账里的一条：key / label / type / hint / 敏感 / 填写策略 + 类型特有键 | 条目模板的 `fields[]`、条目的结构行 `spec` |
| 字段台账 | 「字典」/ `entry fields` | 已知字段清单（模板建议 + 你实际写过什么）；**不拦写入**，没见过的键会自动登记 | 模板 + 各条目扩展行 |
| 条目 | `Entry` | **值 + 身份**：id / 标题 / 一句话说明 desc / 标签 / 父子 / 值 | `store.entries` |
| 结构行 | `entry_fields` | 写时复制的载体：每个条目持自己的字段行；模板只是模板 | SQLite 表 |
| 值行 | `field_data` | 每个字段的值（JSON 文本；敏感值是密文） | SQLite 表 |
| 结构树 | `entry_fields` 的 `kind / parent / sort` | **条目正文就是一棵有序树**：`kind='container'` 的行有 `props`（layout/title/collapsed/ratios）没有值；其余行是字段，归属看自己的 `parent`、顺序看 `sort`（schema v12） |
| 版式 | （已退役） | 显示关系收敛进结构树：`stack` 纵向、`row` 并列（`ratios` 可拖）；已删除的版式 JSON 不再参与读渲染 |
| 平铺区 | （已退役） | 根（`parent IS NULL`）的子节点就是正文，没有「平铺区」这层概念 |
| 模板种子 | `type: 'group'` + `keys` | **仅模板字典仍在旧形状**（等一次 v13 迁移）；条目创建时折成结构树 |
| 资料袋 | `source` | 「先乱入、后整理」的暂存区，内容原样保留；**它不占组**（袋子自己就是一块 UI） | 每个条目模板自带 |
| 资源定位符 | `locator` | `nx-sk://entry|field|file|template/…`：跨条目的稳定引用 | `src/shared/locator.ts` |

> **分组不是字段的「上级」，只是一种字段。** 一个字段完全可以直接散在正文里、不属于任何组；
> 组只决定「这几个字段要不要被一个带标题的容器括起来」。
> **没有组才是正常布局**——加字段直接落在正文（平铺区）里，不用先选一个组；
> 想给某几个字段加个标题时，才建一个组把它们括起来。
> 旧模型里那个自动合成的「未分组」根组已在 v12/v13 迁移里解散；
> 正文编排的唯一真相是结构树（容器行 + `parent`/`sort`），没有版式 JSON、也没有伪面板桶。

### 1.1 两组容易混的名字

- **台账（dictionary）≠ 结构（schema）**：台账是「有哪些字段、长什么样」的**清单**，
  写入不受它限制；真正的结构落在**条目自己的结构行**上（写时复制）。
- **版式（layout）≠ 结构（structure）**：改版式不动字段、不动值；字段增删后版式**幂等自愈**
  （删掉的块摘掉、新字段接组尾）。

---

## 2. 视图侧：面板、块、Peek 子页（三形态）

条目正文有两种**视图**（同一份数据，两种读法）：

| 视图 | 代码 | 什么时候用 |
| --- | --- | --- |
| 块面板 | `components/blockBoard`（grid 模式） | 默认。字段以**块**为单位铺在正文上；组（可选）提供一个带标题的容器把若干块括在一起；拖块头换序、拖左右边缘改宽、高度跟内容走 |
| 表单视图 | 同上（flow 模式） | 长文/表格字段多时逐项填；单列流式，不分栏 |

两个词在这里有固定所指：

- **块（block）= 一个字段**。块头（把手 + 标签 + 字段 key + ⋯ 菜单）+ 块体（真正的控件）。**每个字段都有块。**
- **面板（panel）= 一个组字段给的容器**（`type: 'group'`）。面板标题行是抓手，可折叠、可换序。
  它是**可选的 UI**：字段不在任何组里也照常有块，只是没有那层容器。

> **平铺区不是一种结构，是「没有组」这件事的落点。**
> 正文板上它是**没有标题行**的一块（`.panel.panel-flat`）：不折叠、不换序，
> 字段直接铺在上面——这才是日常布局（加字段就落这儿）。
> 组只在「这几个字段想被一个标题括起来」时才需要。

### 2.1 Peek 子页（peek）：特殊字段的「隔离版式」

有些字段的内容量远超一格输入框——它们不在块体里就地编辑，而是**开一个自己的面板**。
这类面板统一用 `components/peek` 的 **Peek 子页外壳**（底层是 `flexPeek`，用 flexlayout 管几何）。
**名字只有一个：「Peek 子页」**（代码名 `peek`）；它有 **三种打开形态**（mode），
菜单项叫「打开方式」，三种形态的中文标签是「侧边预览 / 居中预览 / 整页」。
不要把「三视面板」「三态子页面」「多模式页面」「次层」当成标准名——它们都是历史上的口语叫法：

| 层面 | 标准名 | 别名（文档/代码里见到时按它理解，但不要再用） |
| --- | --- | --- |
| 条目正文（card / doc） | **主页面**（块板 / 文档视图） | 主层 |
| 字段打开的独立页面 | **Peek 子页** | peek 页面、三视面板、三态子页面、次层、多模式子页面 |
| 子页的打开形态 | **形态（mode）**：`side` / `center` / `fullpage` | 三态、三视 |
| 头部菜单 | **打开方式** | 视图菜单 |

| 形态 | 菜单标签 | 行为 |
| --- | --- | --- |
| `side` | 侧边预览 | 贴右侧，**不遮不挡**，背后列表还能读（默认，也是 `source` 的现状） |
| `center` | 居中预览 | 带遮罩，焦点锁在面板内（Esc 关闭，Tab 不跑到背后） |
| `fullpage` | 整页 | 铺满窗口，适合「这条内容自己就是一页」（快捷键面板默认这个） |

> **主页面（card / doc 视图）只负责呈现，主要操作逻辑在 Peek 子页**——这是两者的分工：
> 条目正文里那个字段只是一块**入口**（一个小按钮 / 一条折叠条），
> 真正的编辑、录入、确认都在 Peek 子页里完成。

**哪些字段使用 Peek 子页**（`Peek` 的使用者，改动时别漏；能力表 `FIELD_CAPS.peek` 登记）：

| 字段 | 面板 | 主页面上的样子 | 位置 |
| --- | --- | --- | --- |
| `grill` | 对齐确认单：逐题回答 + 备注 + 确认回写 | 一个小状态按钮 | `components/fields/grill/panel/` |
| `shortcut` | 键位库：键盘图、录入、导入导出 | 折叠条只报组数/条数 | `components/fields/shortcut/library/` |
| `source` | 原始资料袋：左清单 / 中正文 | 底部一条入口行（箭头 = 就地展开只读清单，整条 = 打开资料袋） | `components/fields/source/`（同目录） |
| `artifact` | AI 回答画廊：多 block renderer | 摘要卡 | `components/fields/artifact/` |
| `quick` | 快速响应工作台：左贴右答 + 历史 | 状态卡 | `components/fields/quick/panel/` |
| `dbdesign` | 数据库设计画布 + 检查器 + DDL 导出 | 摘要卡 | `components/fields/dbdesign/` |
| `mindmap` | 思维导图画布 + Markdown 大纲互转 | 入口卡（节点规模） | `components/fields/mindmap/` |
| `a2ui` | A2UI 组件面：官方 basic catalog 的组件树（邻接表 + dataModel + action） | 摘要卡（标题 + 组件数） | `components/fields/a2ui/` |
| `visualize` | 可视化卡片：HTML 片段在沙箱 iframe 里跑 | 摘要卡（标题 + 片段字符数） | `components/fields/visualize/` |
| `svg-hub` | SVG 演示库：多枚 SVG × 多套风格（画廊 ↔ 工作台） | 入口卡（N 演示 · M 风格） | `components/fields/svg-hub/` + `components/hub/` |
| `html-hub` | HTML 原型库：多个原型 × 多套风格（画廊 ↔ 工作台） | 入口卡（N 演示 · M 风格） | `components/fields/html-hub/` + `components/hub/` |

**Peek 子页的深链路由（任务 #148）**：所有有 Peek 子页的字段都要在 `FIELD_CAPS.peek: true`
登记，并在控件里用 `components/peek/route.ts` 的 `useFieldPeek(def.key, ctx)` 管开关——
打开时把 `#/entries?entry=<id>&peek=<字段 key>` 写回地址栏（`replaceState`），关闭时去掉 `peek`
（保留 entry 等其它参数）。刷新 / 新标签页 / 书签直接打开该 URL 时，对应字段的 Peek 子页自动重开；
Peek 头部「新标签页」链接也用同一个 `peekHash(entryId, fieldKey)`。`tests/unit/peek-route.test.mjs`
钉住「登记了 `peek: true` 的类型都接了 `useFieldPeek`」。

其余「内容多」的字段用的是**就地展开**，不是 Peek 子页：`table`（列设置弹层 + 表格本体）、
`entrylist`（密集迷你表）、`md`（单面实时编辑 + 图库）、`file`（选择/上传弹层）、`reference`（引用芯片）。

> 判断一个字段要不要 Peek 子页：**它是不是「一条独立内容」**（有内部导航、需要长时间停留）。
> 是 → `Peek`；只是「一行/一表数据」→ 就地控件。

---

## 3. 注册表：为什么是表，不是 if/else

一个类型在系统里有多张面孔，每张面孔最终都是**发现层自动派生的表**；每张表的按类型数据都住在类型自己的目录里，
中央**没有按 type 逐行手写的声明**（#203）：

| 表 | 键 | 值 | 谁声明、谁发现 | 漏一项 / 写错的后果 |
| --- | --- | --- | --- | --- |
| `FIELD_TYPES` | — | 类型清单（当前 27 种，按 `manifest.order` 升序） | 每类型 `shared/fields/<type>/manifest.ts` 自己调用 `registerFieldManifest`；`shared/fields/spec.ts` 汇总派生 | 缺 `manifest` / `order` 冲突 → 自注册直接抛错；web 发现层校验目录名 === `manifest.type` |
| `FIELD_MANIFESTS` | `FieldType` | `FieldSpec`：type / label / short / long / subcommands / scenario / getCommand / detect / detectRank / scalar / order / reference | 规格由各 `shared/fields/<type>/manifest.ts` 自注册；`long` 由 core `registry.ts` 扫描后从各目录 `description.generated.ts` 补上 | 缺长描述 → `registry.ts` 抛错；`FIELD_TYPE_LABELS` / `FIELD_DETECTORS` 从它实时派生 |
| `FIELD_BEHAVIOR` | `FieldType` | 8 个钩子 + `describe`（实时读 `fieldSpecOf(type)`）的行为体 | 每类型 `core/fields/<type>/index.ts` 用 `defineBehavior(...)` 产出；`core/fields/registry.ts` 扫描目录动态 import 收集 | 缺目录 / 缺 `behavior` 导出 → 启动即抛；`assertFieldRegistry()` 再校验钩子齐全 |
| `FIELD_SEAL` | `FieldType` | `SealHook \| null`（显式 null = 没有类型级封装） | 同上，`index.ts` 导出 `seal`（可为 `null`）；`registry.ts` 自动收集 | 缺 `seal` 导出 → 启动即抛；`sealOf(type)` 查询 |
| `FIELD_UI` | `FieldType` | `FieldUiManifest`：`type` / Control / doc（Component/kind/enter/convertExcluded）/ caps / glyph / listCount? / menuExtras?（Control / doc.Component 经 `lazyControl` 懒加载） | 每类型 `web/.../fields/<type>/manifest.tsx` 自己声明 `ui.type`；`uiManifest.ts` 用 Vite `import.meta.glob` 自动装配 | 目录名与 `ui.type` 不一致 / 缺 `ui` 导出 → 前端启动即抛；结构测试对账 |
| `FIELD_CONTROLS` / `FIELD_CAPS` / `FIELD_LIST_COUNT` / `FIELD_GLYPHS` / `FIELD_MENU_EXTRAS` | `FieldType` | 面板控件 / 能力 / 列表计数 / 字形 / 菜单附加动作 | `web/.../fields/index.ts` 从 `FIELD_UI` 机械聚合 | 不再手写逐类型行 |
| `DOC_CONTROLS` / `DOC_ENTER_TYPES` / `DOC_CONVERT_EXCLUDED` / `docKindFor` | `FieldType` | 文档适配组件 / 回车提交 / 转换排除 / doc 种类 | `web/.../fields/doc.ts` 从 `FIELD_UI` 机械聚合；每类型 `doc.ts` 绑定自己目录控件或者自定义渲染 | 不再手写逐类型 import |
| `FIELD_SCENARIOS`（历史叫法） | `FieldType` | 业务场景可变零件 `scenario` | **已迁入各类型 `shared/fields/<type>/manifest.ts`**（`scenario.ts` + `scenario: null` 显式占位），随自注册进 `FIELD_MANIFESTS`；`shared/fieldScenario.ts` 只留固定骨架 | `tsc` 仍要求 manifest 字面量填 `scenario`；`fieldSpecOf(type).scenario` 动态取 |

**不再靠 `Record<FieldType, …>` 编译期穷举兜底**（`FieldType = string` 是开放 id）：发现层对目录做严格形状校验，
`assertFieldRegistry()` 在启动时核对「shared manifest 集合 === behavior 集合」、`order` 唯一、8 个钩子函数齐全、
`describe` 长度与 `##` 小节、空值探针不抛；结构测试再钉住目录/清单/文档同步（见 §9）。

`FIELD_CAPS` 是任务 #94 加的**第五张面孔**，理由是「页面不该认识类型名」：
在此之前「哪些类型能手动加」「哪些空块能转」「谁自带标题」「列表行显示什么计数」
散在 `pages/entries`、`blockBoard` 的 `SELF_HEAD_TYPES` 与字段控件里，加类型时必漏一处。
现在它们只有一份声明（每类型 `manifest.tsx` 的 `caps`），页面统一问 `capsOf(type)`；
`tests/unit/field-self-contained.test.mjs` 会扫描页面 / 壳 / 引擎 / 侧栏，出现类型字面量即红。
运行时另有 `behaviorOf()` / `controlOf()` 兜底到 text —— 那是给**历史脏数据**（手改库、降级安装）
留的活路，不是漏实现的许可。

### 3.1 正确样板（N24）：固定骨架 + 每类型零件 + 穷举 Record

`src/shared/fieldScenario.ts`（业务场景复制）是字段扩展的**样板实现**：

- **固定骨架**：`fieldScenarioText` 只拼固定模板——抬头「字段业务场景」→ 条目 → 定位符 →
  读条目 / 读字段 → `[类型自己的业务场景段]` → 通用写回口径 → 可选当前值 JSON；
- **每类型可变零件**：只有需要专属场景的 6 个类型各有 `shared/fields/<type>/scenario.ts`
  （source / dbdesign / mindmap / visualize / svg-hub / html-hub），返回 `FieldScenarioParts`
  （定位字符串 + 内部处理 SOP / 优先级 / 纪律），并在自己的 `manifest.ts` 里登记 `scenario`；
  其余类型显式写 `scenario: null`；
- **自注册表**：每类型 `manifest.ts` 自己调用 `registerFieldManifest`；本文件通过 `fieldSpecOf(type).scenario` 取零件，
  不再维护按类型分支的中央表（也不再有中央 import 清单）；
- **测试口径**：`tests/unit/field-scenario.test.mjs` 钉住模板输出不变。

以后新增字段扩展时优先照抄这套「固定骨架 + 每类型 manifest 零件 + 自注册自动发现」结构：
中央只放流程，不放任何类型名/类型分支；类型知识全部回到 `shared/fields/<type>/manifest.ts`。

字段的 8 个钩子（全部必需，签名见 `src/shared/fields/types.ts` 的 `FieldBehavior`）：

| 钩子 | 干什么 | 失败语义 |
| --- | --- | --- |
| `normalizeDef` | 校验/规范化字段定义 | 拒绝（抛 `badInput`） |
| `coerce` | 写入归一（CLI/面板传进来的原始值 → 落盘形状） | 拒绝写入 |
| `reveal` | 落盘值 → 读出去的形状（含子密文展示） | 降级，不抛 |
| `refs` | 这个值引用了哪些附件 | 降级，跳坏项 |
| `remap` | 导入时把附件 id 重映射到目标库 | 纯映射 |
| `format` | 人读渲染（CLI / dump） | 返回 `null` = 交给通用兜底 |
| `sensitive` | 是否按密文处理 | 不抛 |
| `subFields` | 清单类字段的列（密文子值的判据） | 不抛 |
| `cell`（能力声明，非钩子） | 能不能当表格列 | — |

---

## 4. 目录与文件命名规则

**目录名 = `FIELD_TYPES` 的成员**，没有例外。三个 `fields/` 目录下不允许出现
「功能目录」（曾经有 `shortcutLibrary/`、`grillPanel/`、`autoTextarea/`——它们都已归位）。

允许出现在 `fields/` 顶层的**非目录文件**（白名单写死在测试里，新增要同步这份文档）：

| 位置 | 文件 | 是什么 |
| --- | --- | --- |
| `shared/fields/` | `types.ts` | 词汇表与契约（开放 `FieldType = string` / `FieldDef` / `FieldManifest` / `FieldSpec` / 钩子契约） |
| | `spec.ts` | 零依赖自注册表：`registerFieldManifest` / `attachFieldLongDescription` / `fieldSpecOf`；派生活对象 `FIELD_TYPES`（按 manifest.order）/`FIELD_MANIFESTS`/`FIELD_TYPE_LABELS`/`FIELD_DETECTORS`（按 detectRank 排序） |
| | `detect.ts` | 跨类型 share 的标量 detector 零件（BOOL_TRUE/FALSE、isPlainRow、jsonObject、isFileId…；source 单独的在 `shared/fields/source/detect.ts`） |
| `shared/` | `defTree.ts` | 模板字典 ↔ 结构树（kind/parent/sort）与唯一归一入口 `normalizeDefTree` |
| `core/fields/` | `define.ts` | `defineBehavior(type, overrides)`：默认钩子 + 各类型差异项；`describe` 用 getter 实时读 `fieldSpecOf(type)`（长描述由发现层稍后补上也能读到）；返回 `{ behavior, seal }` |
| | `registry.ts` | 顶层 `await` 扫描目录自动发现：① `shared/fields/*/manifest.ts` + `description.generated.ts` 校验目录名并挂长描述；② `core/fields/*/index.ts` 收集 `behavior` / `seal` 填入 live 表；导出 `behaviorOf` / `sealOf` / `describeOf` / `assertFieldRegistry()` |
| | `behavior-state.ts` | 行为 / 封装运行时状态容器（零 TLA、无发现副作用）：`FIELD_BEHAVIOR` / `FIELD_SEAL` + `behaviorOf` / `sealOf` / `describeOf`；供 `vault` / `attachments` / seal 等行为目录加载期依赖的模块读取，避免与 `registry.ts` 的顶层 await 形成循环死锁 |
| | `seal.ts` | 转出 `FIELD_SEAL` / `sealOf`（兼容旧 import 路径） |
| | `seal-common.ts` | 通用标量封装（`sealScalar`）与打码判定（`looksMasked`） |
| | `common.ts` | 行为体的公共零件（不塞差异） |
| | `policy.ts` | 填写策略、凭据键名启发式、新键类型推断（跨类型；遍历 `FIELD_DETECTORS`，`SCALAR_FIELD_TYPES` 从 manifest `scalar:true` 派生） |
| | `templates.ts` / `seed.ts` / `diff.ts` / `lookup.ts` | 内置模板 / 播种 / 结构对账 / 按 id·标题找模板 |
| `web/…/fields/` | `index.ts` | 从 `FIELD_UI` 机械聚合 `FIELD_CONTROLS` / `FIELD_CAPS` / `FIELD_LIST_COUNT` / `FIELD_MENU_EXTRAS` / `FIELD_GLYPHS` / `SELF_HEAD_TYPES` + 查表函数 |
| | `manifest.ts` | `FieldUiManifest` 契约（`type` / Control / doc / caps / glyph / listCount? / menuExtras?）、`DEFAULT_CAPABILITY` 与 `lazyControl`（按需加载控件 / doc 的包装器） |
| | `uiManifest.ts` | Vite `import.meta.glob` 自动发现 `shared/fields/*/manifest.ts`（浏览器端自注册）与 `./*/manifest.tsx`（校验 `ui.type` === 目录名）→ `FIELD_UI` / `FIELD_UI_TYPES` |
| | `doc.ts` | 从 `FIELD_UI` 机械派生 `DOC_CONTROLS` / `DOC_ENTER_TYPES` / `DOC_CONVERT_EXCLUDED` / `docKindFor` / `docComponentFor`；不再逐个 import 24 份 `doc.ts` |
| | `types.ts` | 控件契约 `ControlProps` / `Control` |

**类型目录内**的文件名约定：

| 文件名 | 含义 | 例子 |
| --- | --- | --- |
| `index.ts` / `index.tsx` | 该层的入口（规格纯函数 / 行为 / 控件） | `core/fields/table/index.ts` |
| `manifest.ts` | shared 层每类型规格（标签 / 描述 / 场景 / 读命令 / detect）；与 `description.generated.ts` 同目录，新增或调整类型时一起改 | `shared/fields/source/manifest.ts` |
| `description.generated.ts` | 该类型的长描述手册（`scripts/gen-field-describe.mjs` 扫描目录生成；来源是 `manifest.reference` 指向的 B 篇或本目录 `long-description.md`；`--check` 对账，勿手改） | `shared/fields/text/description.generated.ts` |
| `long-description.md` | 没有独立 B 篇的标量字段的长描述源文件（由 `pnpm run gen:describe` 编进同目录 `description.generated.ts`） | `shared/fields/text/long-description.md` |
| `scenario.ts` | 该类型专属的业务场景可变零件（只在有专属场景的 6 类型存在） | `shared/fields/source/scenario.ts` |
| `manifest.tsx` | web 层每类型面板知识（Control / doc / caps / glyph / listCount? / menuExtras?） | `web/.../fields/source/manifest.tsx` |
| `seal.ts` | 类型级写入封装（只有 entrylist / table / reference 等需要时） | `core/fields/table/seal.ts` |
| `builtin.ts` | 内置字段常量 + 补全规则（系统字段） | `core/fields/source/builtin.ts`、`ext/builtin.ts` |
| `normalize.ts` | 值/资料的归一（纯规则，只有一份） | `core/fields/source/normalize.ts` |
| `images.ts` | 正文图片引用扫描 | `core/fields/md/images.ts` |
| `panel/` | 该字段的 Peek 子页本体 | `fields/grill/panel/index.tsx` |
| `library/` | 该字段的配套组件库 | `fields/shortcut/library/*` |
| `compute.ts` / `formula.ts` / `schema.ts` / `text.ts` | 表格内核的四块（纯函数） | `shared/fields/table/` |
| `inline.ts` / `smart.ts` / `source.ts` | md 的三件事：只读解析 / 裸地址 / 改写正文 | `shared/fields/md/` |

导出名只有两个：**行为叫 `behavior`，封装叫 `seal`**（27 个类型一个面孔，
不再是 `textBehavior` / `sealEntryList` 各叫各的；注册表用别名 import 保持表可读）。

---

## 5. 依赖方向（以及为什么不能反过来）

```
shared（零依赖） ← core ← modules ← runtime
      ↑                                  ↑
   web/frontend ─────────────────────────┘（只经 HTTP）
```

- **shared 不能 import core**：`tsconfig.web.json` 把 `src/shared/**` 全量纳入浏览器构建，
  一旦拖进 `fs` / `crypto`，面板直接构建不出来。判断方法只有一句：
  **把 shared 单独交给浏览器打包，能零 Node 依赖编译通过吗？**
- **web 不能 import core / modules**：前后端是两个运行时。eslint 的
  `no-restricted-imports` 管住这条，字段结构测试再扫一遍字段目录。
- **core 不能 import modules / runtime / web**：core 是最底层。

---

## 6. 加一个字段类型：只写自己目录的文件（自声明 + 自动发现；与 `docs/design-intent.md` §3.3 同一份清单）

**不需要**改 `types.ts` / `spec.ts` / `core/fields/registry.ts` / `uiManifest.ts` / `styles.css` / 生成脚本里的任何中央清单。

1. `src/shared/fields/<type>/manifest.ts`：写 `export const manifest: FieldManifest = { type: '<type>', order: <唯一数字>,
   label / short / subcommands / scenario / getCommand / detect / scalar / reference?, ... }`，末尾调用
   `registerFieldManifest(manifest)`；有专属业务场景写 `scenario.ts` 并在 manifest 里引用（否则 `scenario: null`）；
2. 长描述：非标量字段在 manifest 写 `reference: 'Bxx-手册名'`（对应 `assets/nx-sk/references/Bxx-手册名.md`）；
   标量字段在本目录写 `long-description.md`；跑 `pnpm run gen:describe` 生成同目录 `description.generated.ts`
   （`gen:describe -- --check` 可由 `tests/unit/field-describe.test.mjs` 对账）；
3. `src/core/fields/<type>/index.ts`：顶部 `import '../../../shared/fields/<type>/manifest.ts';`（自己声明注册），
   用 `defineBehavior('<type>', { …差异钩子, seal })` 导出 `behavior` 与 `seal`；需要碰 vault/文件系统的才写
   `seal.ts` 并传给 `seal`（没有就显式 `seal: null`）；
4. `src/web/frontend/components/fields/<type>/index.tsx` 写控件 + `manifest.tsx` 写 `ui: FieldUiManifest = { type: '<type>', ... }`
   （Control / doc / caps / glyph / listCount? / menuExtras?）；本类型有自有 CSS 就在 `manifest.tsx` 里 `import './xxx.css'`；
   `doc.ts` 非自定义形态直接 import 自己目录控件（不引中央表）；
5. 需要跨端纯逻辑 → `src/shared/fields/<type>/`（零 Node 依赖）；
6. 需要 Peek 子页 → `manifest.tsx` 的 `caps` 写 `peek: true`，控件用 `components/peek` 的 `Peek` + `useFieldPeek`，
   子页本体放该类型的 `panel/`；
7. 补测试：`tests/unit/fields.test.ts` 的 coerce/format 断言 + 契约测试的全类型往返；`docs/field-notion-ux.md` 照样例加一节
   （`doc-adapters.test.mjs` 断言小节数 === `FIELD_TYPES` 数）。

**自检兜底**：目录名必须 === `manifest.type`（web 还有 `ui.type`）；`order` 必须唯一；缺 `manifest` / `behavior` / `seal` /
`description.generated.ts` / `manifest.tsx` 任一，Node 启动（`registry.ts`）或前端启动（`uiManifest.ts`）或结构测试直接报错。

---

## 7. 内置字段与「不是字段的东西」

**结构与顺序不是字段**（schema v12）：它们就是条目自己的 `entry_fields` 行——
`parent` 说归属、`sort` 说顺序、`props` 说容器怎么排。旧的「版式与顺序住 `entries.ext`」已退役：
它是**条目自身属性**，与 `entries.description`（desc）同一条纪律：
不进 `values`、不参与完整度、不在字段下拉框里、不属于任何分组。

| 东西 | 是什么 | 住在哪 | 谁维护 |
| --- | --- | --- | --- |
| 结构树 | 这一条自己的块归属与顺序（含容器与并列比例） | `entry_fields.kind/parent/sort` | 面板拖拽 / `entry block-move` |
| 「原始资料」袋 | 每个非空白条目模板自带的**内置字段**（不占组） | 字段台账 + 每条条目一行 | `ensureSourceBuiltin`（`core/fields/source/builtin.ts`） |
| 条目 desc | 一句话说明（不是字段） | `entries.description` 列 | `entry update --desc` |

内置字段的三条纪律（加同类字段时照抄）：

1. **内置规则只写一处**：`ensureSourceBuiltin` 是唯一造它的地方，
   读路径（`normalizeTemplate`）与写路径（`addTemplate` / `updateTemplate`）都调它——
   规则不可能有第二份，也就不会「读出来补一次、写回去又变一次」。
2. **读侧统一摘掉**：旧的容器行（合成的「未分组」根组、`sourceGroup`）在 v12/v13
   迁移里解散；运行时只认结构树，不再有 `isLegacyContainerDef` 之类的读侧兜底。
3. **不参与填写**：内置字段不进完整度（既不欠「未填」，也不算「主动不填」）、
   不占组（袋子自己就是一块 UI）。

结构树是**每条条目自己的**，所以同一个模板下的两条可以各摆各的——**改一条不动全部**。

---

## 8. 旧路径 → 新路径（这次重组的搬迁表）

| 旧位置 | 新位置 |
| --- | --- |
| `src/core/fields/behaviors/<type>.ts` | `src/core/fields/<type>/index.ts`（导出 `behavior`） |
| `src/core/fields/behaviors/common.ts` | `src/core/fields/common.ts` |
| `src/core/fields/seal/<type>.ts` | `src/core/fields/<type>/seal.ts`（导出 `seal`） |
| `src/core/fields/seal/index.ts` | `src/core/fields/seal.ts` |
| `src/core/fields/seal/common.ts` | `src/core/fields/seal-common.ts` |
| `src/core/fields/source-bag.ts` | `src/core/fields/source/builtin.ts` |
| `src/core/fields/ext-field.ts` | （已撤销：ext 不再是字段，改住 `entries.ext` 列，见 §7） |
| `src/core/source.ts` | `src/core/fields/source/normalize.ts` |
| `src/core/mdimages.ts` | `src/core/fields/md/images.ts` |
| `src/shared/table.ts` + `src/shared/table/*` | `src/shared/fields/table/index.ts` + `…/table/*` |
| `src/shared/grill.ts` | `src/shared/fields/grill/index.ts` |
| `src/shared/shortcut.ts` | `src/shared/fields/shortcut/index.ts` |
| `src/shared/entryExt.ts` | （仍在原位：ext 文档不是字段类型，是条目自身的属性） |
| `src/web/frontend/util/md{Inline,Smart,Source}.ts` | `src/shared/fields/md/{inline,smart,source}.ts` |
| `…/components/fields/grillPanel/` | `…/components/fields/grill/panel/` |
| `…/components/fields/shortcutLibrary/` | `…/components/fields/shortcut/library/` |
| `…/components/fields/autoTextarea/` | `…/components/ui/autoTextarea.tsx`（跨字段共享零件，不是类型） |

---

## 9. 这套约定由什么兜住

| 会怎么坏 | 谁拦 |
| --- | --- |
| 加了类型没写行为/控件 | 发现层启动自检：`registry.ts` 校验 shared manifest 与 core 目录一致、`assertFieldRegistry()` 校验钩子/长描述/order；web `uiManifest.ts` 校验 `ui.type` === 目录名、缺导出即抛；`field-structure` 等测试对账 |
| 中央又长出按类型手写的大表 | `tests/unit/field-structure.test.mjs`：「字段类型 manifest 收口」条目断言三层每类型都有 manifest、中央无 `FIELD_GET_COMMANDS` / `FIELD_SCENARIOS` 表 |
| 面板把能力/字形写回中央 | `tests/unit/field-self-contained.test.mjs`：`FIELD_CAPS` 由 `FIELD_UI` 派生、每类型 `manifest.tsx` 自己声明 `type` 与 `caps:`、`uiManifest.ts` 用 `import.meta.glob` 自动发现（无逐类型 import） |
| doc 适配又逐个 import 24 份 | `tests/unit/doc-adapters.test.mjs`：`doc.ts` 由 `FIELD_UI` 机械派生、非自定义 `doc.ts` 只 import 自己目录控件 |
| Peek 能力登记漂移 | `tests/unit/peek-route.test.mjs`：从每类型 `manifest.tsx` 的 `caps.peek` 读 10 个 Peek 类型，并校验控件接 `useFieldPeek(fieldKey, ctx)` |
| 类型目录缺一层（写了 core 忘了 web） | `tests/unit/field-structure.test.mjs` 第 1 条 |
| 「功能目录」以别名长回来（又是 shortcutLibrary） | 同上第 2 条（顶层只允许类型目录 + 白名单文件） |
| 旧路径又被引用回来 | 同上第 3 条（旧路径必须不存在） |
| shared 里混进 fs/crypto | 同上第 4 条 + 浏览器构建 |
| 行为体有实现但注册表是 null（或反之） | 同上第 5/6 条 |
| 控件偷懒直接 import core 读库 | 同上第 7 条 + eslint 边界规则 |
| 页面 / 壳 / 引擎里按类型名分支 | `tests/unit/field-self-contained.test.mjs`（类型名只许出现在注册表与字段目录） |
| 一个类型目录 import 兄弟类型目录 | 同上第 1 条（字段之间只能经注册表互相认识） |
| 文档过时 | 每个目录的 `index.ts` 头部注释写「为什么这样分」，本文只写约定与清单 |
