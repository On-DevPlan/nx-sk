# 字段架构与命名（一个字段类型 = 三层同名目录）

> **v15（2026-12-06，任务 #86）：条目模板已整体删除。** 下文出现「模板 / 栏目」的行是历史形状，
> 现在的唯一容器是条目：字段台账与结构行（`entry_fields`）都在条目自己身上；新建条目可空白
> 或从现有条目复制结构。以 `docs/doc-mode.md` 与代码当前形状为准。

> 这份文档回答两个问题：**「字段」这件事由哪些零件组成、每个零件叫什么」**，
> 以及**「我要改/加一个字段类型时，代码该放哪」**。
>
> 结论先给：**一个字段类型 = 三层同名目录**，目录名永远等于 `FIELD_TYPES` 里的那个字符串。
> 结构一致性由 `tests/unit/field-structure.test.mjs` 钉住（目录缺一个、目录外长出散件、
> shared 层混进 Node 依赖，都会当场变红）。

---

## 0. 一张图看懂

```
                        ┌──────────────────────────────┐
   词汇表（唯一声明）    │ src/shared/fields/types.ts   │  FIELD_TYPES / FieldDef / FieldValue
                        └──────────────┬───────────────┘
                                       │ 一个 type 一个目录（名字 = type）
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
┌───────────────────┐        ┌──────────────────────┐        ┌────────────────────────────┐
│ shared 层：规格    │        │ core 层：行为 + 封装  │        │ web 层：控件                │
│ shared/fields/    │        │ core/fields/<type>/  │        │ components/fields/<type>/   │
│   <type>/         │        │   index.ts → behavior│        │   index.tsx → control       │
│ （零依赖，可省略） │        │   seal.ts  → seal    │        │   panel/ library/ …         │
└───────────────────┘        └──────────────────────┘        └────────────────────────────┘
                                       │                              │
                              前后端各一张注册表：              FIELD_CONTROLS（面板控件表）
                              FIELD_BEHAVIOR / FIELD_SEAL
```

三个「同一套文件约定」的落点：

| 层 | 目录 | 入口文件 | 必须导出 | 依赖约束 |
| --- | --- | --- | --- | --- |
| 规格 | `src/shared/fields/<type>/` | `index.ts` | 类型/纯函数（按需） | **零 Node 依赖**（浏览器要打包） |
| 行为 | `src/core/fields/<type>/` | `index.ts` | `behavior: FieldBehavior` | 可依赖 `core/**`；不得依赖 modules / runtime / web |
| 封装 | `src/core/fields/<type>/` | `seal.ts`（只有需要时） | `seal: SealHook` | 同上；可以碰 vault 密钥 |
| 控件 | `src/web/frontend/components/fields/<type>/` | `index.tsx` | `Control`（默认导出或具名） | **不得 import `core/**`、`node:*`**；只能走 HTTP |

> 「规格」层是**可选**的：标量字段（text / number / date…）没有跨端逻辑，
> 它们的形状只由 `FieldDef` 的判别联合描述，不必凭空建目录。
> 反过来，一旦这段逻辑前后端都要用（表格计算、快捷键解析、grill 文档、md 行内解析、ext 版式归一），
> 它就**必须**落在 shared —— 两份实现必然漂移成「面板算出来的合计和 CLI 打出来的不一样」。

---

## 1. 概念构成：从「栏目」到「一格值」

自上而下，每一层只回答一个问题。**名字就是代码里的名字**，不要另外发明同义词。

| 概念 | 代码里的名字 | 一句话 | 住在哪 |
| --- | --- | --- | --- |
| 栏目 / 条目模板 | `Template`（旧称 section） | **结构**：持有字段台账与默认版式；只负责新建条目时的初始化，不拥有条目 | `store.templates` |
| 字段类型 | `FieldType` / `FIELD_TYPES` | **词汇表**：24 种类型，顺序是可见行为（下拉框按它排） | `src/shared/fields/types.ts` |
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

一个类型在系统里有四张面孔，每张面孔都是**一把把键穷举的表**：

| 表 | 键 | 值 | 漏一项的后果 |
| --- | --- | --- | --- |
| `FIELD_TYPES` | — | 类型清单（唯一来源，当前 24 种） | 其它表会编译不过（`Record<FieldType, …>`） |
| `FIELD_BEHAVIOR` | `FieldType` | 8 个钩子 + `describe`（定位短描述 / 分小节的完整手册 / 专属子命令；长度门槛 `DESCRIBE_MIN`）的行为体 | `tsc` 报缺属性 |
| `FIELD_SEAL` | `FieldType` | `SealHook \| null`（显式 null = 没有类型级封装） | `tsc` 报缺属性 |
| `FIELD_CONTROLS` | `FieldType` | 面板控件 | `tsc` 报缺属性 |
| `FIELD_CAPS` | `FieldType` | 能力（可添加 / 可转换 / 自带标题 / 列表计数 / 纯正文） | `tsc` 报缺属性 |
| `FIELD_SCENARIOS`（shared/fieldScenario.ts） | `FieldType` | 「业务场景复制」的字段类型实现（定位字符串 + 内部处理信息；`null` = 走通用写回口径） | `tsc` 报缺属性 |

四张 `Record` 是**编译期兜底**：加一种类型，少写任何一张表都编不过。

`FIELD_CAPS` 是任务 #94 加的**第五张面孔**，理由是「页面不该认识类型名」：
在此之前「哪些类型能手动加」「哪些空块能转」「谁自带标题」「列表行显示什么计数」
散在 `pages/entries`、`blockBoard` 的 `SELF_HEAD_TYPES` 与字段控件里，加类型时必漏一处。
现在它们只有一份声明，页面统一问 `capsOf(type)`；`tests/unit/field-self-contained.test.mjs`
还会扫描页面 / 壳 / 引擎 / 侧栏，出现类型字面量即红。
运行时另有 `behaviorOf()` / `controlOf()` 兜底到 text —— 那是给**历史脏数据**（手改库、降级安装）
留的活路，不是漏实现的许可。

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
| `shared/fields/` | `types.ts` | 词汇表（FIELD_TYPES / FieldDef / FieldValue / 钩子契约） |
| `shared/` | `defTree.ts` | 模板字典 ↔ 结构树（kind/parent/sort）与唯一归一入口 `normalizeDefTree` |
| `core/fields/` | `registry.ts` | `FIELD_BEHAVIOR` 表 + `behaviorOf` |
| | `seal.ts` | `FIELD_SEAL` 表 + `sealOf` |
| | `seal-common.ts` | 通用标量封装（`sealScalar`）与打码判定（`looksMasked`） |
| | `common.ts` | 行为体的公共零件（不塞差异） |
| | `policy.ts` | 填写策略、凭据键名启发式、新键类型推断（跨类型） |
| | `templates.ts` / `seed.ts` / `diff.ts` / `lookup.ts` | 内置模板 / 播种 / 结构对账 / 按 id·标题找模板 |
| `web/…/fields/` | `index.ts` | `FIELD_CONTROLS` 表 + `controlOf` |
| | `types.ts` | 控件契约 `ControlProps` / `Control` |

**类型目录内**的文件名约定：

| 文件名 | 含义 | 例子 |
| --- | --- | --- |
| `index.ts` / `index.tsx` | 该层的入口（规格 / 行为 / 控件） | `core/fields/table/index.ts` |
| `seal.ts` | 类型级写入封装（只有 debug / entrylist / table 有） | `core/fields/table/seal.ts` |
| `builtin.ts` | 内置字段常量 + 补全规则（系统字段） | `core/fields/source/builtin.ts`、`ext/builtin.ts` |
| `normalize.ts` | 值/资料的归一（纯规则，只有一份） | `core/fields/source/normalize.ts` |
| `images.ts` | 正文图片引用扫描 | `core/fields/md/images.ts` |
| `panel/` | 该字段的 Peek 子页本体 | `fields/grill/panel/index.tsx` |
| `library/` | 该字段的配套组件库 | `fields/shortcut/library/*` |
| `compute.ts` / `formula.ts` / `schema.ts` / `text.ts` | 表格内核的四块（纯函数） | `shared/fields/table/` |
| `inline.ts` / `smart.ts` / `source.ts` | md 的三件事：只读解析 / 裸地址 / 改写正文 | `shared/fields/md/` |

导出名只有两个：**行为叫 `behavior`，封装叫 `seal`**（24 个类型一个面孔，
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

## 6. 加一个字段类型：8 步（与 `docs/design-intent.md` §3.3 同一份清单）

1. `src/shared/fields/types.ts`：`FIELD_TYPES` 加一项，补 `FieldDef` 判别联合与 `FieldValue`；
2. `src/core/fields/<type>/index.ts`：写行为体，导出 `behavior`（8 个钩子一个都不能少）；
3. `src/core/fields/<type>/seal.ts`（按需）：需要碰 vault/文件系统就写，并在 `core/fields/seal.ts` 注册；
4. `src/web/frontend/components/fields/<type>/index.tsx`：写控件，在 `components/fields/index.ts` 注册；
5. 需要跨端纯逻辑 → `src/shared/fields/<type>/`（零 Node 依赖）；
6. 需要 Peek 子页 → 用 `components/peek` 的 `Peek`，子页本体放该类型的 `panel/`；
7. `src/shared/blockLayout.ts` 的 `WIDE_TYPES` / `DEFAULT_PX`（系统字段例外：`ext` 不渲染块）；
8. 补测试：`tests/unit/fields.test.ts` 的 coerce/format 断言 + 契约测试的全类型往返。

第 1 步之后，**第 2/4 步不补就编译不过**（两张 `Record`）。这是设计目标，不是副作用。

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
| 加了类型没写行为/控件 | `Record<FieldType, …>` 编译期报缺属性 |
| 类型目录缺一层（写了 core 忘了 web） | `tests/unit/field-structure.test.mjs` 第 1 条 |
| 「功能目录」以别名长回来（又是 shortcutLibrary） | 同上第 2 条（顶层只允许类型目录 + 白名单文件） |
| 旧路径又被引用回来 | 同上第 3 条（旧路径必须不存在） |
| shared 里混进 fs/crypto | 同上第 4 条 + 浏览器构建 |
| 行为体有实现但注册表是 null（或反之） | 同上第 5/6 条 |
| 控件偷懒直接 import core 读库 | 同上第 7 条 + eslint 边界规则 |
| 页面 / 壳 / 引擎里按类型名分支 | `tests/unit/field-self-contained.test.mjs`（类型名只许出现在注册表与字段目录） |
| 一个类型目录 import 兄弟类型目录 | 同上第 1 条（字段之间只能经注册表互相认识） |
| 文档过时 | 每个目录的 `index.ts` 头部注释写「为什么这样分」，本文只写约定与清单 |
