# Changelog

本文件格式参考 [Keep a Changelog](https://keepachangelog.com/)，中文正文。

## [Unreleased] - 2027-01-02 命名空间：条目按空间分类存放与快速筛选（任务 #96）

### Added

- **namespace 数据层（schema v20）**：`namespaces` 表（内置默认空间「默认」不可改名/删除）+
  `entries.namespace_id NOT NULL REFERENCES namespaces(id) ON DELETE RESTRICT`——每条条目恰好属于
  一个空间，老条目迁移时统一归入默认空间，删除空间时条目迁回默认，库里不会出现孤儿条目。
  迁移可重跑（`CREATE TABLE IF NOT EXISTS` / 种子行 `ON CONFLICT DO NOTHING` / ALTER 前探列），
  兼容 web-hub-repair 的版本回退存量形状。
- **空间 CRUD（CLI/HTTP 同源）**：`namespace list|add|update|remove` 四条 action（GET/POST
  `/api/namespaces`、PATCH/DELETE `/api/namespaces/:ref`），重名 conflict；`add` 支持
  `move-entries` 建完即移入；list 带每空间条目数；写命令全部声明 dry-run。
- **条目归属**：`entry-list` 支持 `namespace` 过滤（id 优先、名称回退）并与 `q` 搜索联动；
  `entry-add` 支持 `namespace`（未指定继承父条目空间，否则默认）；`entry-update` 可改归属。
- **侧栏空间选择器**（参照 nx-kv NsPicker）：搜索行「当前空间 ▾」弹出面板——筛选输入、
  每行名称+条目数、「全部空间」视图、底部「＋ 新建空间 / 管理命名空间…」；role=menu、Escape 关闭。
- **管理弹窗 / 表单弹窗**：搜索过滤、内置行「内置」tag 禁改删、改名/删除（删除前 dialog 确认、
  提示条目回默认）、底部新建；新建/重命名共用一份表单（aria-modal、Enter 提交、busy 防重）。
- **创建/编辑归属**：聚焦空间下侧栏「＋」新建条目直接落该空间；条目右栏大纲属性区新增
  「命名空间」下拉移动归属；搜索时不受聚焦限制（全库检索）。聚焦空间落 localStorage
  `nx-sk-ns-focus`（纯 UI 选择），刷新后仍在；未知聚焦回退默认空间。
- 测试：迁移/形状/manifest/contract 单测同步到 v20；Playwright 真机探针覆盖 CRUD/内置保护/
  CLI 同源/移动与筛选/搜索联动/页面重载/pageerror 空（独立 home/db/端口）。

## [Unreleased] - 2027-01-02 文档模式页面互链：@ 搜索 / [[双链]] 占位 / 空格提问（任务 #218）

### Added

- **`@` 页面链接（正文里搜条目）**：文字块里输入 `@` 贴着输入框弹出页面搜索结果（后端复用
  `GET /api/resources/search?scope=reference&kind=entry`，与 reference 字段的检索面板同一份数据），
  ↑↓ / Enter / Tab / Esc 可选；`@关键字` 从文字里移除，并在该块下方新建**页面链接块**——
  `docStyle='ref'` 的 `reference` 字段（值 `{ v: 1, refs: ['nx-sk://entry/<id>'] }`，底层就是资源引用字段）。
  chip 主文本是被引用条目的实时标题（resolve-batch），点击经导航守卫打开，失效链标灰退回复制定位符。
- **`[[标题]]` 占位双链（参考 nx-kn）**：标题本身就是写作提示词；输入即按标题查库，没有就自动新建一个
  临时子条目（`parent` = 当前条目，同名复用），块下方出现可点开的 `[[标题]]` chip；非 DSH 面板不摆死按钮。
- **空块行首敲一次空格 → 提问框（Notion AI 式）**：在该块下方弹出会话框，回车把问题写成 source 袋里的
  一条待领取任务，正文带「文档第 N 行附近（共 M 行）」与附近几块的内容（`shared/docLinks.ts` 的
  `buildDocAskTask`）；文档视图里内置「原始资料」不再显示成块（大纲同步隐藏），提问成为它与正文之间的唯一入口。
- **DSH 面板里的两种「交给 DSH」**：`[[标题]]` chip 右侧按钮（创建 / 补全子条目）、提问框回车（入 source 后
  直接把 source 业务场景 + 这条问题发给 DSH）。提示词分两层：标准上下文包在 `<nx-sk>…</nx-sk>` 里，
  用户要求写在块外（`用户要求（优先于系统上下文）`）。
- `source` 字段的业务场景（业务场景复制 / 交给 DSH）整份包进 `<nx-sk>…</nx-sk>`；其它字段类型不包。
- 服务端：`block-add` / `block-set` 接受 `--doc-style ref`，只允许挂在 `reference` 字段上。
- 测试：`tests/unit/doc-links.test.mjs`（@ 探测 / 双链解析 / 提问任务 / `<nx-sk>` 层级 / ref 块校验）、
  `tests/web-doc-links.mjs`（@ 搜索建块 + chip 跳转、[[双链]] 建临时子条目、空格提问入 source、
  DSH 面板两种发送与提示词层级）。

### Changed

- 文档视图不再渲染内置「原始资料」（source）块，正文中间不摆资料条；卡片视图不变。

## [Unreleased] - 2027-01-02 文档模式反馈收口：默认自动保存 / 对齐 / 乐观加块（任务 #217）

### Changed

- **文档模式默认直接保存，不再常驻「未保存」提示**（Notion 口径）：文档视图恒走自动保存
  （不看设置项 `autoSaveFields`；该设置只管卡片/画布，默认仍关），停手 800ms 自动 PATCH 落盘、成功静默不弹提示。
  只有自动保存失败或断网时才在卡片顶部显示一条失败提示 `未保存 · 失去连接` / `未保存 · 保存失败：<原因>`
  +「重试 / 放弃改动」；恢复联网（`online` 事件）自动重试，成功后提示消失。手动模式仍保留原脏值条。
- **自动保存开着时导航不再弹「未保存」确认框**：跨条目 / 侧栏 / 工具页 / 新建 / 复制之前先静默落盘再走，
  失败则留在原页显示失败条。手动模式仍弹原「保存并打开 / 取消」确认框。
- **文字块输入缓冲调整**：去掉「首字符立即落草稿」（那是给旧脏值条做插入位移用的），统一停手 300ms
  再进草稿——连续打字不再在途中被自动保存存成半句。
- **对齐**：文档视图一条左基线——标题 / 正文 / 底部「添加块」文字都从正文列起（左侧留 86px 沟槽列，
  窄屏 66px）；`+ 添加块` 的 `+` 与块沟槽 `+` 同几何逐像素对齐；空文档占位同列。
  失败/脏值条的 sticky 顶位改成 `top: 0`（不再压到标题上）。

### Performance

- **块操作响应直用**：`block-add / block-set / block-remove / block-move / block-convert` 的响应本来
  就带整条条目，面板直接拿它更新 detail，不再 POST 完再 GET 列表 + GET 条目（省两次往返与整页重读；
  打码态回退 `mask=1` 重读）。
- **乐观加块**：Enter 拆块 / `+` 添加块 / 多行粘贴先用预分配的 `f_<16 hex>` key（`block-add --field-key`，
  服务端只认系统哈希形态且不撞车才沿用）把新块立刻画出来并聚焦，再后台串行落库；响应回来以响应为准，
  失败移除并保留原块文字。120 块实测 Enter → 出块+聚焦 64ms → 8ms（4× CPU 节流 314ms → 47ms），
  Enter 后立刻连打不再丢字。
- **行级 memo**：`DocBlockRow` React.memo + `DocBoard` 行回调稳定引用 + `useFieldActions` 稳定字段动作表，
  自动保存重读 / 打字不再把 100+ 行全部重画。

### Added

- 测试：`tests/web-doc-autosave.mjs`（默认自动保存不常驻提示 / 失败与断网提示 / 对齐几何 / 乐观加块不丢字）、
  `tests/unit/optimistic-blocks.test.mjs`（待确认块顺序 / 值 / set）、`entry-tree.test.mjs` 补 `--field-key`
  采纳与回退；`web-doc.mjs` / `web-all-fields.mjs` 同步为文档模式自动保存口径。
- `block-add` 新增 `--field-key`（面板预分配 key；非法或撞车回退系统生成）。

## [Unreleased] - 2027-01-02 文档模式 v3：Notion 式块编辑器 + 文档/块视图双向优化 + 重字段按钮 Peek（任务 #216）

### Added

- **文档块模型（`docStyle`）**：文档视图里新建的每个块仍是字段行 + 值，在字段 `spec` 上标
  `docStyle`（`p / h1 / h2 / h3 / ul / ol / todo / toggle / quote / callout / divider / code / link /
  image / attachment`）与 `docChecked`（待办勾选）；`text` 承载文字类块、`file` 承载 image/attachment。
  CLI / HTTP：`entry block-add --doc-style <样式> [--doc-checked]`、
  `entry block-set --doc-style <样式> / --doc-checked=false`（校验样式合法性与 text/file 值形状匹配）。
- **共享投影 `src/shared/docBlocks.ts`**（零依赖，前后端共用）：`projectCardNodes` 把同父连续的文档块
  收拢成一个虚拟只读 md 块（`props = { docMerge: true, markdown, sourceKeys }`），遇特殊/普通字段切开；
  列表 / 待办 / 引用 / 标题 / 分割线 / 代码围栏（自动加长）/ 链接 / 图片 / 附件都有显式 md 映射；
  `docOrderedNumbers` 与合并口径一致（空 ol 不占号）；全空 run 不产出合并块。
- **文档视图重写为 `components/docBoard/`（Notion 式块编辑器）**：根仍是 `.board-doc`；
  单行自增高文字块（**一个句子就是一个块，块内严禁换行符**）：Enter / Shift+Enter 在光标处拆块、
  块首 Backspace 并进上一块 / 空列表回退段落 / 空段落删块、↑↓ 跨文字块、多行粘贴自动拆块、
  空块 `/` 打开分组块菜单（基础块 / 媒体与链接 / 字段 + 快捷键提示 + 过滤 + 键盘 + IME 守卫）；
  多行粘贴按行首 markdown 前缀识别（`# ` / `- ` / `1. ` / `- [x] ` / `> ` / `---` / 围栏代码）并拆成对应样式的块；
- **Markdown 输入快捷语法**（Notion 手感，`shared/docBlocks.ts` 的 `mdShortcutOf`）：段落块里敲
  `# ` / `## ` / `### ` / `- ` / `* ` / `1. ` / `[] ` / `> ` / `! ` / `---` / 三反引号，就地换成对应块样式
  （只认行首、只作用于段落，正文中间的 `a- ` 不误触发）；
- **Alt+↑↓ 整块移动**与**粘贴图片进正文**：与卡片视图同一组键位（只与同级兄弟换序、不改归属）；
  文字块里 `Ctrl+V` / 拖入图片会逐张上传附件库并在本块下方插入图片块；
- **删除块可撤回**：块删除是归档（行与值都留着），给一条带「撤回」的提示；撤回调 `block-restore`，
  块连同样式、值、原位置一起回来（并块不给撤回，避免合并后的文字重复）；
- **列表缩进（Tab / Shift+Tab）**：列表 / 待办可缩进 0~3 级（`spec.docIndent`，乐观更新连按不丢），
  段落与标题上 Tab 仍是焦点导航；合并成 md 时输出嵌套列表，有序列表每级独立编号；
  CLI：`entry block-add / block-set --doc-indent <0~3>`；
  hover 左侧沟槽（`+` 加块 / 拖柄换序 / 转换 Turn into：文字与媒体块任何内容可换样式保留内容，换字段类型仅空块 /
  块菜单）；待办块点选写回 `docChecked`；
  图片 / 附件块内联预览 + 上传 + 移除；代码块主层是按钮（报行数）→ Peek 等宽多行编辑（支持 `?peek=` 深链）。
- **重字段 = 按钮 + Peek（块视图 → 文档视图的优化模式）**：`md` 与 `textarea` 登记 `caps.peek = true`，
  文档视图里收成「标题 + 摘要 + 行数/字数」按钮，点开 Peek 才是完整编辑面（md 仍是 CodeMirror 实时编辑），
  支持 `?peek=<字段 key>` 深链；其余 Peek 字段（quick / grill / artifact / table …）沿用各自按钮。
- **卡片只读合并块（文档视图 → 块视图的优化模式）**：`EntryDetailColumn` 用 `projectCardNodes` 投影，
  `BlockBoard` 把虚拟块渲染成只读 `MdView`（图片按附件表解析）+「只读 · 由文档视图的 N 个块合并为 md」
  +「去文档视图编辑」按钮切回文档视图；不可编辑不可拖。两边通用的普通字段（quick / md / number …）仍可编辑。
- **条目页结构块操作**拆到 `pages/entries/useEntryBlockOps.ts`（`index.tsx` 798 → 758 行）：
  `addBlockAfter` 支持文档块样式 / 初值 / `set`（拆块与多行粘贴时把当前块新值随本次 POST 原子落盘），
  `removeBlock` 支持 `set`（并块先写合并值再删行，不保存刷新也不丢字 / 不重复）。
- 字段 UI manifest 新增 `doc.role`（`text / media / peek / inline`）：文档块编辑器按角色分派，不按字段类型名写分支；
  各类型 `doc.ts` 继续接管普通字段的文档呈现。
- 测试：`tests/unit/doc-blocks.test.mjs`（投影：owner 例子 5 块 → 3 块、列表/代码/待办/链接、空 run、围栏加长）；
  `tests/web-doc.mjs` 重写为 v3 两条（只读合并 + 重字段 Peek / 编辑手感全链路：拆块并块、斜杠、待办、代码、粘贴）；
  `tests/web-md-live.mjs` / `tests/web-md-table.mjs` 文档段改为「md 按钮 → Peek 编辑面」；
  `tests/unit/peek-route.test.mjs` 同步为 16 类 Peek（含 md / textarea）。

### Changed

- 文档视图不再把 md / textarea 铺在正文里，也不再允许单块内软换行（旧 v1/v2 的 `Shift+Enter` 软换行行为已取消）。
- `docs/doc-mode.md` 重写为 v3；`docs/field-notion-ux.md` 的 `textarea` / `md` 小节同步。
- `table` 字段保持「多维表格」语义：不参与文档块合并、不当作 md 表格（在两种视图里都是它自己的字段块）。

### Performance

- **文档视图打字不再逐字重渲染整页**：正在输入的这一段停在块内本地 state，首字符立即落草稿
  （「未保存」条行为不变），连续输入停手 300ms 再落尾巴；失焦 / 拆块 / 并块 / 缩进 / 移动 /
  粘贴 / md 快捷语法前一律先落盘。120 块连打 30 字：p50 8.9ms → 0.9ms、p95 17.2ms → 7.5ms；
  4x CPU 节流下 30 键总耗时 4336ms → 1942ms（CDP profile 量法，见 `process.txt` 第 10 轮）。
  同时修掉一个真回归：失焦才落盘会让「未保存」条在按压中间插入 31px、把真实点击挤丢。

### Fixed

- **嵌套有序列表在卡片视图里渲染成平表**：合并 md 的缩进宽度改为按**父级 marker** 算
  （`- ` 2 列 / `1. ` 3 列 / `- [ ] ` 6 列）；统一 2 空格时 `1. ` 的子项会被当成同层懒续行，
  一个 `<ol>` 里序号 3/4 串行。
- **多行粘贴第 3 行起掉出容器、默认名重复**：服务端 `block-add` 在只给 `before` 时继承锚点父级；
  面板记住本轮新建块的位置，粘贴循环维护已用名集合。
- **`1. ` 转义是无效转义**（`\1. ` 会把反斜杠显示出来）：改成转点号 `1\. `。
- **粘贴带缩进的 Markdown 列表丢层级**：行首缩进折成 `docIndent`（0~3），单位取**这段文本里最小的
  正缩进**——手写 md 的 2 空格、网页复制的 4 空格、Tab 都只算一级（旧版写死 2 会让 4 空格跳两级）。
- **空态重字段在文档正文里是一段说明文案、而不是一个按钮**：artifact / html-hub / mindmap /
  svg-hub / rive / visualize / dbdesign / a2ui / blender 空着时收成 `.doc-peek-btn`，点它就**就地**
  展开控件本体（空态里的「载入示例 / 打开…」入口照旧可用）；md / textarea / quick 保持自带按钮，
  table 仍就地编辑。
- **待办嵌套在卡片视图里变成字面 `- [ ] 子`**：缩进宽度按实际 marker 算（`ul` / `todo` 只算 `- `，
  `ol` 按序号位数），修正上一轮把待办当 `- [ ] `（6 列）的同族回归。
- **有序列表第 10 项起子项变平表**：`10. ` 宽 4，缩进宽度按序号位数算。
- **容器内连删两块后乱序撤回反序**：归档锚点改在含归档行的兄弟里取，恢复沿归档链找最近活锚点。
- **有序列表编号在文档视图与卡片 md 之间分叉**（两处补齐）：分割线（value 空但 md 是 `---`）与
  非文档字段（空 quick 同样是卡片 run 边界）都算列表断点；判空改用 `docBlockMd` 产物，两处同一口径。
- **有序列表编号在文档视图与卡片 md 之间分叉**（首修）：缩进更深的子列表与空块都不再打断父级 ol 的连续编号
  （`1. 甲 / 子(ul) / 1. 丙` 两处都显示 1、2）。
- **粘贴带缩进的列表时首块缩进丢失**：首块的 `indent` 随样式一起落 `spec.docIndent`。
- **字段 manifest 半死元数据**：删掉无人读的 `doc.enter / doc.convertExcluded`（25 个类型）；
  文档视图建块的聚焦只由编辑器自己的 `pendingFocus` 负责（不再被页面层二次聚焦抢光标）。
- **乱序撤回块位置错**：归档前把左右活兄弟 key 记进 `meta`（`detachedPrev / detachedNext`），
  恢复优先按锚点插回——「删 B 删 C、先撤 B 再撤 C」也回到 A B C D（旧实现会变成 A C B D）。
- **Markdown 快捷语法转样式后会残留前缀字符**：敲 `-` 的第一次按键已把 `-` 写进块值，`- ` 触发
  快捷语法只换样式、不清内容，块变成列表后显示成 `-`，继续输入成了 `-快捷列表`。现在命中快捷语法时
  把吃掉前缀后的正文（通常空串）推上草稿，样式与内容一起对齐（面板自测第 ⑩ 步抓到）。

## [Unreleased] - 2027-01-01 dsh 全局任务台：目录结构 / 环境与设置交给一个 DSH 会话（任务 #215）

### Added

- **左侧栏底部新增 `dsh` 工具页**（`pages/dsh/index.tsx`，`#/dsh`）：面向**全局**的 nx-sk 任务——
  条目目录结构的整理（`entry move` / `entry move-many`）、全局设置与环境变量（`setting set` / `NX_SK_*`），
  以及任何「带整库上下文交给 AI」的自由任务。形态与条目字段同一个心智：任务正文 + 可增删的键 / 值配置行，
  发送时由 `shared/dshGlobalTask.ts` 拼成提示词（任务 → 配置字段 → 当前上下文 → 目录树 → CLI 口径 → 纪律）。
- **全局会话复用**：全局任务用固定 key `nx-sk:dsh:global` 作为 `entryId` 交给宿主，同一面板多次发送
  追加到同一条 DSH 会话（`packages/dsh-nx-sk` 的 entry-sessions 映射），与条目各自的会话互不串台。
- **普通网页端不发死消息**：不在 DSH 面板（`?embed=dsh`）时不渲染发送按钮，只给「复制提示词」；
  草稿（模式 / 正文 / 配置行）落 localStorage，刷新不丢。
- **凭据边界**：提示词里的设置只读白名单（`DSH_SAFE_SETTING_KEYS`），`routeApiKey` / `llmApiKey`
  的值一个字都不附（要看自己跑 `nx-sk setting get`）；目录树最多带 200 条，其余给读全量的命令。
- 测试：`tests/unit/dsh-global-task.test.mjs`（段序 / 预填 / 目录树缩进与截断 / 凭据不外泄 / 脏值不产生
  undefined），`tests/web-dsh-global.mjs`（侧栏入口、模式切换、配置行、复制提示词，以及 `?embed=dsh` iframe
  里发送给宿主的 prompt 与 `entryId` 断言）；`tests/web-no-entry-list.mjs` 的导航清单同步为附件 / dsh / 设置。

## [Unreleased] - 2027-01-01 action 层：flags 手工解析改为 zod 声明式校验

### Changed

- **新增 `src/runtime/action-schema.ts`**：把 `args` / `flags` 声明编译成 zod schema——
  归一化（number / boolean 真值词 / array 逗号切分 / kv 的 `k=v` / json 的 `@文件`）走 `transform`，
  必填、enum、optional、default 全由 zod 表达；`applySpec` 只做一次 `safeParse`。
  于是「缺参数」与「类型/枚举错」走同一条上报通道，CLI 与 HTTP 两个入口共用同一份校验。
- **可选 `schema` 契约**：`actionSpec({ …, schema: z.object({...}) })` 会在归一化之后 pipe 进来
  做业务级校验（跨字段 refine、范围），`CtxOf<typeof spec>` 随之取 `z.output`——155 条既有 action
  的声明面与 handler 一行未改，新 action 可以直接写 zod。
- **对外文案与退出码零退化**：`缺少必填参数: <ref> --summary`（聚合点名 + `details.missing`）、
  `--depth 需要数字，收到 …`、`--side 只能是 ours / theirs，收到 …`、`--set 需要 key=value 形式 …`
  逐条保持原样（`tests/unit/action-schema.test.mjs` 13 条钉住）；未声明的键仍被 strip
  （HTTP body 的多余字段不漏进 service）。
- 删掉 `spec.ts` 里重复的 `coerce` / `readFileTextSync`（归一化搬进 schema 层，逐 type 的 if/else 不再分家）；
  `action-base.ts` / `argsafe.ts` 里「没有引入 zod」的过时说明同步改写。
- 测试：`tests/unit/action-schema.test.mjs` 新增 13 条（缺必填聚合、各 type 归一化与报错、enum、
  default、strip、rest 数组、schema pipe、缓存、issue 格式化）；`pnpm run test:unit` 597 条全通过，
  `test:smoke` 53 项通过。

## [Unreleased] - 2027-01-01 CLI action 层：三级 help 与没带参数不直接拒绝

### Changed

- **`--help` / `-h` 修真**：此前把 `--help` 当 `help` 词塞进 token，导致 `nx-sk entry --help` /
  `nx-sk entry add --help` 报「未知命令 / 多余的位置参数」。现任意位置（`--` 之前）生效：
  顶层概览 / 命令组列表 / 单条命令详情（用法 + 参数/选项表，标必填/可选/默认）。
- **`help <主题…>` 支持多段**：`args` 新增 `rest` 尾部收参，`nx-sk help entry add` 与
  `nx-sk entry add --help` 同义；`entry get help` 里的 help 仍是条目名。
- **help 词可出现在中间**：`nx-sk entry help` ≡ `entry --help`、`nx-sk entry help add`
  ≡ `entry add --help`（与 nx-nx / nx-kv / server-cli-web 模板同口径）。判据只有一条：
  help 之前的 token 解析不出「收位置参数的命令」才当求助词——`entry get help` 查的仍是
  名为 help 的条目，`entry add help` 里的 help 仍是标题值。
- **命令组不带子命令**（`nx-sk entry`）：给出该组 help + 「缺少子命令: entry」，
  退出码 1，`--json` 返回 `INVALID_INPUT` + `details.subcommands`。
- **缺必填参数**（`nx-sk entry get`）：错误点名 `缺少必填参数: <ref>` 并补打该命令详情；
  `details.missing` 列出缺失项。`runCli(argv, io)` 支持注入输出通道（测试用）。
- 测试：新增 `tests/unit/help.test.mjs` 9 条。

## [Unreleased] - 2026-12-31 全 UX 对照表 + 飞书实时版像素复刻（任务 #214）

### Changed

- **table 字段照飞书实时版再复刻一层**（`components/fields/table/chrome.tsx` / `table.css` / `grid.tsx` /
  `sortPanel.tsx` / `filterPanel.tsx` / `groupPanel.tsx` / `viewPanels.tsx` / `fieldConfig.tsx` / `index.tsx` +
  `components/ui/popover.tsx`）：用 ego-browser 在已登录飞书多维表格实测（2026-12-31）后：
  - 工具条改**纯图标**：高 26、入口 36×26、图标 16px、添加记录主蓝，名称走 tooltip / aria-label；无下边框。
  - 未设 width 的列默认宽度 96 → **160px**，表头 / 日期 / 金额不再被截断。
  - 筛选 / 排序 / 分组 / 填色浮层统一 **518 宽**、padding 16 0、标题蓝色 `?`；排序去序号列、方向改两段式分段控件、
    「选择条件 ▾」改为真正打开字段选择器；筛选空态不再写「还没有筛选条件」，有条件下才显示 and/or + 清空。
  - 行高菜单 220 → 120 宽；字段属性卡修 flex 压缩导致的底部重叠。
  - **去掉字段属性「单位」输入**（owner 指示），表头 / 记录详情不再渲染单位 chip；标签照飞书改「标题 / 字段类型」。
    `unit` 仅保留在数据层兼容旧值与 CLI，面板不再编辑。
- 分组浮层照飞书改条件行（字段 + 选项顺序/选项倒序 + ×；无分组时「选择条件 ▾」→ 字段选择器）；视图模型加
  `groupDir: 'asc' | 'desc'`（默认 asc，旧值补默认；倒序反转预设桶、空值恒最后）。
- 排序面板补「自动排序」真开关：视图模型加 `autoSort`（默认 true）；关闭后改值不重排（冻结当前行序，
  排序条件变化才重排），逻辑在 `useAppliedView.ts`。
- 排序 / 筛选 / 分组面板有条件下底部出「另存为新视图」蓝色链接（复制当前视图配置并切到新视图）。
- 行高照飞书改四档 低 / 中等 / 高 / 超高（32 / 56 / 84 / 120，默认低）；旧视图默认 `medium` 读时迁移为 `short`，视觉不变；
  行高菜单当前项主蓝字 + 示意条（去掉 ✓）。
- 工具条「添加记录」补 44×26 分体 ▾（真实菜单：添加记录并打开详情 / 仅添加一行）。
- 旧数据 `unit` 在 UI 单元格 / 合计 / 详情也不再追加（数据层保留兼容 CLI/API）。
- 新增 `docs/table-ux-matrix.md`：9 组 59 项全 UX 对照表（飞书实时值 / 本地基线 / 本轮 / 差异 / 路线图）；
  `docs/table-multidim-acceptance.md` 追加 §R（并声明 A2 / C5 / A6 / D3 / D2 相关旧口径以 §R 为准）。
- 测试 `tests/web-table.mjs`：工具条 aria-label + 36×26 + 纯图标 + 添加记录分体 ▾ 菜单（开关闭 / 仅添加一行 / 打开详情）、
  排序两段方向 / 518 / ? / 98×32 选择条件 / 自动排序冻结 / 另存为新视图、分组条件行与选项倒序、填色面板标题与 518、
  行高四档与旧视图迁移（`table-view.test.mjs`）、字段属性无单位输入 / 无 `.tf-unit` / 合计不含旧 unit、标题/字段类型标签断言。
- 证据：`.tool/present/214/`（不入库）——飞书实时截图 + 量取、本地 before/after、`cmp-*-deep.png` 并排图。

## [Unreleased] - 2026-12-31 对照飞书官方 + 开源多维表格细节复刻（任务 #211）

### Changed

- **table 字段第二轮细节复刻**（`components/fields/table/table.css` + `grid.tsx` + `ui.tsx` + `fieldConfig.tsx` +
  `asset/icon/index.tsx` + `ui/popover.tsx`）：在已登录的飞书多维表格网页版重新量取，并对照开源多维表格
  APITable（`GRID_OPTION_ITEM_HEIGHT = 20` / `GRID_CELL_VALUE_PADDING = 10`）与 Teable（字段 / 记录菜单）后：
  - 主表单元格单选胶囊改 **20 高 / 12px**（下拉与记录详情里的编辑胶囊保持 24 / 13）；单元格左内边距 10。
  - 行 hover 底色 `#F2F3F5`，首列盖一层「记录标题 + 打开记录（新图标 `open-record`）+ 下方插入一行」工具条
    （容器不吃指针事件，点标题仍落输入框、聚焦即让位）；行号区与首列之间去竖线、行号 12px；添加行只在左沟留 `＋`。
  - 分组段首加 16px `#FCFCFC` 间隔带；组头胶囊 20 高并按选项轮转 pastel（视图填色优先）；计数改「N 条记录」。
  - 字段列表行距改 44（34 行 + 间隙 + 落在间隙里的 1px 分隔线）；搜索 39 高带 0.8px 下分隔线、placeholder
    「搜索」（无障碍名仍「搜索字段」）；footer 去分隔线；眼睛 / `⋯` 改 16px 图标、`⋯` 横向三点；`gap 4`。
  - 单选下拉：选中项灰底 `#EDEEF0` 内缩 4px 圆角 4、**去掉右侧对勾**；去掉搜索与列表间分隔线；
    打开列表不预选第一行（↑↓ / hover 才高亮，选中值靠灰底表达）。
  - 主表日期格静息隐藏浏览器日历图标（hover / focus 才露）；勾选框用主蓝 `#1456F0`。
  - 视图激活 tab 改白底 + 1px 描边 + 蓝图标、14px 字；浮层默认圆角 12（菜单类 6）、面板内边距 12/8、
    控件 32 高 + 边框 `#D0D3D6`；表格细滚动条。
- 测试 `tests/web-table.mjs` 补 #211 断言（胶囊尺寸、添加行无文案、行 hover 工具条、字段搜索 placeholder /
  分隔线 / 行距、下拉无对勾 + 选中项灰底、分组计数文案）；文档同步
  `docs/table-multidim-acceptance.md` §Q、`docs/field-notion-ux.md` §10、`docs/behavior-parity.md` D13、
  `assets/nx-sk/references/B01-表格.md`；证据在 `.tool/present/211/`（不入库）。

## [Unreleased] - 2026-12-31 照飞书复刻多维表格 UI/UX 与 CSS + Peek 记录列视图（任务 #210）

### Changed

- **table 字段照着飞书多维表格网页版复刻视觉与交互**（`components/fields/table/table.css` + `ui.tsx` +
  `fieldConfig.tsx` + `recordDetail.tsx` + `grid.tsx` + `ui/popover.tsx`）：用已登录的飞书页面 DevTools 量取
  颜色 / 尺寸后抄进 `.tablefield` / `.tbl-pop` / `.tbl-peek` 作用域变量 `--tfu-*`（字色 `#1F2329`、网格线
  `#DEE0E3`、行高 32 / 表头 35、胶囊 24 高 13px/22 + 8 色 pastel 轮转、字段列表 262 宽 / 圆角 12 / 行高 34 /
  hover 蓝底、菜单 180 宽 / 圆角 6 / 项高 32、下拉搜索 36 高 / 选项行 32 高、主蓝 `#1456F0`）。
  字段配置一级不再设标题栏；行尾 `⋯` 改为贴行右侧的上下文菜单（编辑 / 创建编组 / 删除 置顶置底，六项动作保留）；
  单选格胶囊内嵌 × 且只在激活格可点（修隐藏 × 落格子中线误清值）；未激活格不再常显箭头。
- **记录详情（Peek 列视图）改为飞书式单列堆叠**：字段小标签（图标 + 列名）在上、值在下，单选为彩色胶囊，
  空值占位「请输入内容 / 请选择选项 / 年-月-日」；数字左对齐；双击行非控件区也可打开该行 Peek。
- **缺陷修复**：`.tf-rownum` 不再拦截指针事件（行尾 `⋮` → 打开记录可点）；`usePopoverBack` 在一级登记空回调
  导致 Esc 关不掉浮层；Popover 支持 `data-popover-ignore`（点触发元素内部 × 不当作点外）。
- 测试 `tests/web-table.mjs` 同步 New DOM 并补 #210 断言（⋯ 菜单顺序与列表保持可见、点单选格中线不误清、
  双击行打开 Peek 且单选为胶囊）；文档同步 `docs/table-multidim-acceptance.md` §P、`docs/field-notion-ux.md` §10、
  `docs/behavior-parity.md` §2.D D12、`assets/nx-sk/references/B01-表格.md`。证据在 `.tool/present/210/`（不入库）。

## [Unreleased] - 2026-12-30 单选格胶囊 + 可搜索/创建选项下拉（任务 #209）

### Changed

- **table 字段的单选格改为飞书式「胶囊 + 可搜索下拉」**（`components/fields/table/ui.tsx` `SelectCell` +
  `table.css` + `viewOps.ts` `addOptionPatch`）：单元格显示选项胶囊（沿用填色 token）+ `×` 清空，点开下拉
  顶部是「查找或创建选项」搜索框，选项按胶囊列出、当前项打勾；输入不存在的名称出现「创建选项「…」」，
  点击即把新选项写回列定义并选中（列定义与单元格值同一次 commit，不互相覆盖）；不在候选里的旧值保留
  「（不在候选里）」；主表与 Peek 记录详情共用同一控件。`tests/web-table.mjs` 覆盖选已有 / 创建新选项 /
  × 清空 / 写回列定义。文档同步 `assets/nx-sk/references/B01-表格.md` 与 `docs/table-multidim-acceptance.md` §O。

## [Unreleased] - 2026-12-30 table 字段高级多维表格 + Peek 记录列视图（任务 #207 / #208）

### Added

- **table 字段升级为高级多维表格**（`src/shared/fields/table/view.ts` + `components/fields/table/*` +
  `components/ui/popover.tsx`）：
  - 主页面只呈现数据：视图标签栏（多视图 / 重命名 / 复制 / 删除 / 单视图也显示 `＋`）+ 一行 8 入口工具条
    （添加记录 / 字段配置 / 视图配置 / 筛选 / 分组 / 排序 / 行高 / 填色）+ 表头（16×16 类型图标、列宽可拖、
    双击恢复默认、`⋯` 进属性卡）+ 数据行 + 表尾统计；旧底部「统计行复选框 + N 行 · N 列」条删除（开关进视图配置）。
  - 一套共用浮层壳 `components/ui/popover.tsx`（portal / 夹紧 / 上翻 / 点外 / Esc 逐层退 / Tab 焦点圈 / 归还焦点）；
    所有浮层是「搜索框 + 纵向列表」的嵌套层级：字段配置（列表 → 属性卡 → 字段类型列表，支持编组缩进）、
    视图配置、筛选（按列类型出操作符与值控件）、排序（多条件 / 方向切换 / 同列不重复）、分组（select/bool）、
    行高（短/中/高）、填色（select 选项逐项上色，颜色由既有 token 派生）、属性可见性（搜索 / 眼睛 / 全部隐藏 /
    拖拽列序 / 主列不可隐藏）。
  - 视图引擎纯函数（`applyView`）口径写死为 **筛选 → 分组 → 组内排序**，表尾统计按筛选后的可见行算；
    视图配置 `views` / `activeView` 与字段编组 `columnGroups` 以 plain JSON 存进表格值（旧值零迁移、
    保存时显式写回默认视图；非法的 views 报 `badInput`，未知列 / 操作符降级丢弃）。
  - **记录详情走 Peek 子页列视图**：`table` 登记 `caps.peek = true`，`?entry=<条目>&peek=<字段 key>` 深链；
    侧边 / 居中 / 整页三态，内容为「一条记录按字段纵向列出的列视图」（类型图标 + 列名 + 可编辑值，
    与主表同一份数据双向同步，底部 `＋ 新增字段`）；行 `⋯` 菜单新增「打开记录」，「＋ 添加记录」后直接打开。
  - 修复旧缺陷 D11（列选项输入触发未定义 `setOptsTick`）；修复全局 `.right { margin-left: auto }` 把右对齐
    列头 / 单元格压成内容宽、拖列宽看不出变宽的问题。
  - 新增 icon：`eye-off / filter / group / sort / row-height / palette / columns / grid` 与 8 种列类型 + 计算列
    共 9 颗 `type-*` 线性图标（登记进 `asset/icon`）。
  - 测试：`tests/unit/table-view.test.mjs`（视图纯函数 + core 透传 9 条）、`tests/web-table.mjs`（端到端：
    字段配置 / 排序 / 筛选 / 可见性 / 分组 / 行高 / 填色 / 列宽 / Peek 记录详情深链 / 视图持久化，已进 `test:web`）。
  - 文档：`docs/table-multidim-acceptance.md`（补 §O 实现记录）、`docs/field-notion-ux.md` §10、
    `docs/behavior-parity.md` §2.D、`assets/nx-sk/references/B01-表格.md`（+ 生成物）。

## [Unreleased] - 2026-12-30 顶栏工具栏落地方案 C：全排零框 + 完整度迷你进度条（任务 #79）

### Changed

- **顶栏动作组改「全无框」**（`styles.css` + `pages/entries/CompletenessPill.tsx` + `pages/entries/EntryTopActions.tsx` + `App.tsx`）：
  第 6 轮四个原型只出设计、没动生产代码，本轮主人点名「方案c实施」，把第 6 轮的 C 版
  （`docs/evidence/2026-12-30-round6-prototypes/c-all-bare.html`）落地成生产代码——
  ① 顶栏里每一枚图标钮（大纲 / 打码 / 更多 / 刷新数据）**去框**：无边框、透明底、22×22，
  默认 `--mid` 字色，hover 才出 `--hover` 底 + `--ink` 字色，focus-visible 保留 2px accent 焦点圈；
  ② **开关态只用颜色表达**：`on` 态不再有实心底、也不再要描边，只把字色改成 `--accent`，形状零变化
  （选择器改用 `.app .crumbs .topbar-act.on`，特异性压住 `.btn.ghost.on` 与 `.icon-btn.on` 这两条会抢底色的老规则）；
  ③ 完整度显示左边补一根 **34×3 的迷你进度条**（槽 `--soft-2`、填充 `--accent`、`aria-hidden`），
  百分比数字用 `tabular-nums` + 600 字重——第 6 轮已落地的「完整度不要胶囊 border」口径原样保留；
  ④ 完整度与图标组之间加一根 1px 弱竖线，把「信息」与「动作」分开。
  popover 内容与跳转、`aria-haspopup` / `aria-expanded` / caret、「更多」菜单的动作清单、
  刷新键的位置与 `btn` 类名全部保持原样（`tests/web-entry-head.mjs` 的落位断言不受影响）。
  实测（真实 app，临时 HOME）：整排占宽 197px → 236.6px（迷你进度条占 34px），
  四枚图标钮的 border 由 `1px solid` 变为 `0px none`、底色全透明。
  设计与取舍、以及仍待主人拍板的项（caret 去留 / 图标是否换 pane-side / 分隔线留否）见
  `docs/evidence/2026-12-30-round7/`。

## [Unreleased] - 2026-12-29 「新建条目」改成纯加号 icon 钮（任务 #75）

### Changed

- **侧栏「新建条目」改为纯图标按钮**（`components/appSidebar/index.tsx` + `styles.css`）：删掉按钮里的「新建条目」文字节点，
  只留加号 icon，规格与右侧「收起全部条目」钮完全一致（26×26、borderless、hover 显底 `--sb-hover`，两条样式规则合并共用）。
  行为（`onClick` / `closeOverlay` / `onAddEntry(null)`）零改动；accessible name 靠新增的 `aria-label="新建条目"` 保住
  （`tests/web-no-entry-list.mjs` 按 name 定位的断言不受影响）；顺带清理了随之失效的 `.sb-new-btn` / `.sb .btn.ghost` 死样式。

## [Unreleased] - 2026-12-29 面板三处 UI 调整：侧栏按钮挪到搜索框后、主区动作组上移一行、左下角删存放路径（任务 #71）

### Changed

- **侧栏顶部两颗图标钮挪到搜索框后面**（`components/appSidebar/index.tsx`）：「收起为 icon 轨」（☰）与
  「完全隐藏」（👁）原本在品牌行（`nx-sk v0.49.0`）右侧，现在与「搜索条目 / 字段」输入框同一行、
  跟在输入框后面。图标、`title` / `aria-label`、点击行为、样式一律不变，只改位置；窄侧栏（200px 下限）
  与浮层形态都放得下（`.sb-search` 改 flex 行，输入框吃掉剩余宽度）。
- **主区右上角动作组上移一行 + 「条目 · N 条」统计删掉**（`App.tsx` + `pages/entries/EntryTopActions.tsx`
  + `util/topbarSlot.ts`）：完整度胶囊 / 大纲 / 打码 / 更多四件套原来在条目页自己的 48px sticky 条目头里
  （与「条目 · N 条」同一行），现在整体上移一行到 App 顶栏 `.crumbs`，落在「刷新数据」左边；同一批注里
  被红框圈住的「条目 · N 条」统计一并删掉——于是条目页不再有第二条头部行，主区只剩顶栏一行。
  状态仍留在条目页，DOM 位置归顶栏：用顶栏插槽（`TopbarSlotContext`）+ portal 搬过去，不必把半个页面
  状态提到 App。`EntryStickyHead.tsx` 随之退役。窄屏配套修正：顶栏内容变多后窄屏会外溢成整页横向
  滚动，改为「面包屑先让位（可压缩可裁）+ 顶栏自己横滚」。
- **左下角不再显示存放路径**（`components/appSidebar/index.tsx` + `styles.css`）：侧栏底部那一行
  `~/.nx-sk/nxsk.db` 按批注删掉（`.sb-foot` / `.sb-store` 一并退役）。只删这行界面显示——设置页里的
  路径信息与 `core/paths.ts` 的路径逻辑都不动。

## [Unreleased] - 2026-12-29 source 任务支持 @ file 字段提及（任务 #200）

### Added

- **source 任务输入窗口的 @ 提及（`TaskComposer` + 新模块）**：
  - 打 `@` 弹出当前条目的其他 `file` 字段清单（`mentionFields.ts` 从条目字段定义 / 值 / 结构评论 /
    附件库拼出字段名 + 短介绍：字段 key 与该字段挂的附件名；输入关键字过滤，↑↓ / Enter / Tab 选中，
    Esc 收起；`MentionMenu.tsx` portal 到 body 的 fixed 弹层，不被卡片 / Peek 的 overflow 裁掉）；
  - 选中后正文里显示为内嵌提及胶囊 `@简历`（与附件胶囊同族样式；悬停预览显示短介绍；Backspace 整颗删）；
  - 发送时任务原文记可解析标记 `@[简历](nx-sk://field/<条目id>/<字段key>)`（复用 `shared/locator.ts` 的字段定位符，
    语法收口在 `src/shared/fields/source/mention.ts`）；任务标题 / 摘要里压成 `@简历`，不露 locator；
  - 主页面卡片与资料袋 Peek 左栏共用同一台输入组件，@ 菜单两处一致；`BoardContext` 增补条目当前草稿的
    字段定义 / 值 / 结构（source 据此知道同条目有哪些 file 字段）。
- **领取任务时提及转纯文本并携带短介绍**（`src/core/fields/source/mentions.ts`）：
  - `task list`（含 `--json` / `--prompt`）与 `entry source` 展开 token 为
    `@简历（file 字段 f_xxx，附件：张三-简历.pdf、张三-简历-旧.pdf）`（空字段写「暂无附件」，
    字段已删写「字段已不存在」，有字段评论时附上「说明：…」）；落盘的 `item.text` 原文不改；
  - 面板任务面板的显示 / 「领取并执行」/ 复制、以及「交给 DSH」提示词里的任务文本走同一份展开；
  - 新增单测 `tests/unit/source-mention.test.mjs` 与端到端 `tests/web-source-mention.mjs`
    （@ 菜单 / 过滤 / 胶囊 / 落盘 token / task list 纯文本短介绍 / 面板展示 / Peek 共用）。
- 同步随包手册 `assets/nx-sk/references/{B05-原始资料,A01-领取source命令}.md`、
  `docs/source-command-sop.md` 与字段长描述生成物。

## [Unreleased] - 2026-12-28 source 收成两种区块（任务 / 附件）+ 胶囊附件任务输入窗口（任务 #192）

### Changed

- **source 数据设计收成两种区块：任务（`kind: 'task'`）与附件（`kind: 'file'`）**（`shared/fields/source`、`core/fields/source/normalize.ts`）：
  - 去掉 `text` / `url` 两种可写类型；老数据只读兼容——读入时老的 `text` / `url` 归一成 `task`
    （`nx-sk ` 开头的命令任务保留状态 / 结果 / 回执，普通文字与网址进草稿态），`file` 仍是 `file`；
  - 任务是待办队列（不再参与同名取代），天然带 ack（`ackAt`）与状态机；附件同样记入袋回执 `ackAt` 与状态
    （`pending` 已收下 → `done` 已完成 / `deleted`）；任务可携带附件（`files: [附件条目 id]`）；
  - 新增 `applyTaskPatch` / `cascadeTaskFiles`（shared 唯一写口径）：任务标 `done` 时它携带的附件一起标 `done`，
    任务退回待领取 / 草稿或改原文重置时附件退回 `pending`；服务端 `task mark` / `task update` 与面板共用；
  - `task add` 新增 `--file`（携带附件：先进附件库再作为附件条目入袋并挂到任务上）；`task list --json` 的
    任务视图带 `files`；`source add --file` 与任务入袋都返回 ack（附件的 ack 含 `kind: 'file'`）；
  - `source add` 去掉 `--url`（网址写进任务正文即可）；`source get` / `entry get` / `field describe` 的输出口径同步。
- **source 业务场景提示词重写**（`shared/fields/source/scenario.ts`）：先 `nx-sk field list` 初始化上下文；
  指明「source 里都是草稿、所有内容都要结构化进条目字段」「只有任务 / 附件两种区块」「附件也有入袋回执 ackAt 与状态」
  「任务完成联动携带的附件」；并入工作区里已有的口径「有现成的表格字段就用表格字段，不要用 md 表格」。
- **主页面卡片与 Peek 左栏共用一台任务输入窗口**（`components/fields/source/TaskComposer.tsx`）：
  - 输入框内上方是**附件胶囊**（图标 + 文件名 + 移除），悬停 / 聚焦弹出**悬浮预览**（图片缩略图 / 文件名 + 本地 · 大小）；
    支持选文件 / 粘贴 / 拖入进胶囊；下方 markdown 文本框**自适应高度且有上限**（超出框内滚动）；
  - 工具栏：回形针（给任务加附件）、资料袋入口、条数 / 待领取、就地清单箭头、**交给 DSH**（DSH 面板里：输入的任务
    入袋后连同业务场景立即发给 DSH；输入为空时把待领取任务交给它）、发送；入袋回执带任务 id 与携带附件数；
  - 主页面卡片不再只能「文字 / 任务」二选一，Peek 左栏的「文字 / 任务」tab 与文字编辑器退场；Peek 仍有
    「添加附件到袋」（不挂任务、直接作为附件条目入袋）与清单区拖文件入袋。
- **任务正文按 markdown 渲染 / 编辑**（`CommandPanel.tsx`）：只读态用 MdView 渲染；「编辑任务」换成 md 实时编辑器
  （CodeMirror live preview，与 md 字段同一台，从 `fields/md/live.tsx` 移到共享的 `components/mdLive/` 供两处复用，
  不再跨字段目录 import）；Ctrl+Enter 保存、Esc 取消；任务的携带附件以胶囊列出（悬停预览、点击切到那条附件）。
- **附件视图**（`SourceDrawer.tsx`）：选中附件看预览 / 下载 / 入袋回执时间 / 状态（已收下 / 已完成）/ 人工标记完成或改回待处理，
  并提示它被哪条任务携带（联动关系）；`InlineList` / 清单 / 历史里的种类标签统一成「任务 / 附件」。
- **拆分 `source/index.tsx`**（原 786 行）：抽屉体独立到 `SourceDrawer.tsx`，输入窗口 `TaskComposer.tsx`，
  纯函数 `sendTask.ts` / `upload.ts`，入口只留第一层与注册表出口。
- 文档与测试同步：`assets/nx-sk/references/{B05-原始资料,A01-领取source命令}.md`、`docs/source-command-sop.md`、
  `src/shared/fields/source/description.generated.ts`；单测 `source-{normalize,command,task,command-cli}` /
  `field-scenario` 改为任务 / 附件口径并新增「附件 ack + 任务完成联动附件 + 退回」回归。
- **反馈第 2 轮（任务 #194）**：
  - 附件胶囊的悬浮预览改成共享的 `FilePreview`（`createPortal` 到 body + fixed 按胶囊 rect 摆放）——
    主页面卡片上不再被 `.blk-body` 的 overflow 裁掉，也正确锚在悬停的那颗胶囊上；图片胶囊悬停显示真实
    缩略图（最大 232×160，contain），其它文件仍是「图标 + 文件名 + 本地 · 大小」，随图片加载后重新摆位；
  - 资料袋清单的「移除」立刻落盘（之前只改本地草稿，刷新后旧的「文字」资料又回来，等于删不掉）；
    移除附件时同步摘掉任务 `files` 里的悬空引用（`shared` 的 `removeBagItem`，`source remove` 与服务端同口径）；
  - 软删（已删除）的条目不再混在当前清单，收进可展开的「已删除 N 条（可找回）」栏（附件视图可恢复为已收下）；
  - 测试：`web-source-task` 新增悬浮预览 portal / 视口内 / 不压胶囊 / 图片缩略图断言，新增
    `web-source-remove`（旧文字移除落盘持久化 + 软删收栏与找回），单测补 `removeBagItem` 悬空引用回归。
- **反馈第 3 轮（任务 #195）**：
  - 任务输入窗口的附件胶囊改成**嵌在正文里面**：输入区从「正文上方单独一排胶囊 + textarea」换成一块
    contenteditable 正文，胶囊是正文里的行内节点（`contenteditable=false`，带 `data-src-chip`）——
    在光标处插入、前后接着打字、随文字换行；选文件 / 粘贴 / 拖入都插到当前光标处（光标离开正文时用最近一次
    正文选区落位）；Backspace / 选中删除整颗删胶囊并清理预览 URL；回车 = 发送、Shift+Enter 换行、粘贴只进纯文本；
  - 任务原文序列化只取正文文字（胶囊按一个词位收成空格、不把文件名拼进正文），携带附件按胶囊在正文里的顺序入袋；
  - 胶囊内容用 `createPortal` 画进正文宿主节点（React 不接管 contenteditable 的文字子节点，避免光标跳动）；
    悬浮预览（`FilePreview`）与 `.src-chip` / `.src-chip-wrap` 样式沿用；空正文用 `is-empty` + `::before` 画 placeholder；
  - 测试：`web-source-task` 改为断言胶囊是 `.src-composer-input` 的子节点、夹在两段文字中间且落在正文框内，
    发送时任务原文不含胶囊文件名、携带附件数不变；同步 B05 / SOP / 字段长描述生成物。
- **反馈第 4 轮（任务 #197 评论）**：
  - 任务输入窗口粘贴的纯文本超过 300 行时不再塞进正文：自动存成 `粘贴文本-YYYYMMDD-HHmmss.txt`
    附件进附件库，并以文件胶囊形式插在正文光标处（胶囊悬浮预览看文件名 + 本地大小，发送时随任务入袋）；
    300 行及以内仍按普通文本粘贴；转存时给一句 toast 说明。
- **反馈第 5 轮（任务 #199）**：
  - 任务输入窗口工具栏的「交给 DSH」按钮改成纯图标圆钮（28×28，与右侧发送圆钮同尺寸）：
    直接用 DeepSeek 官方鲸鱼 logo（`DeepSeekLogo`，`asset/icon` 唯一出口里的实心品牌标）当图标，
    不再显示「交给 DSH」文字；`data-dsh-send="composer"`、`title` / `aria-label="交给 DSH"` 保留
    （悬浮说明与无障碍名不变），hover / disabled 仍随按钮的 `currentColor` 变色。

## [Unreleased] - 2026-12-28 条目头部 / source Peek 头部收口（任务 #191）

### Changed

- **条目页头部收成一行**：删掉独立的「条目 · N 条」工具栏（统计与侧栏收起时的「新建条目」兜底并入
  48px sticky 条目头）；sticky 条目头不再重复画面包屑（路径由 App 顶栏 `.crumbs` 承担），右侧
  大纲 / 打码 / 更多收成图标按钮（保留原 aria-label / aria-pressed）；条目标题去掉「名称」小标签并补占位符。
- **Peek 子页头部（所有字段共用）改成 42px 单行**：左「条目名 › 字段名」+ 弱化的副标题 / 计数，右统一动作区。
  字段级通用动作（定位复制 / 业务场景复制）收进 ⋯「字段操作」菜单（与块头 ⋯ 同一套动作名）；
  「交给 DSH」收成图标按钮（DSH 面板里仍常驻，`data-dsh-send="field"` 不变）；关闭改为图标 + aria-label。
- **source 资料袋裁剪重复项**：去掉副标题「资料袋」、空袋不显示「0 条」、右侧正文头去掉重复的种类标；
  命令任务历史的入口从 Peek 头部移到资料袋左栏底部（「任务历史」，仍开同一层历史视图）。
- 同步 `tests/web-entry-head.mjs` / `tests/web-field-ref.mjs` / `tests/web-field-scenario.mjs`
  与随包手册 `assets/nx-sk/references/{A02,B05,B14}` 的说法。

## [Unreleased] - 2026-12-28 field list / field describe 不再讲解源码知识（任务 #190）

### Changed

- **`nx-sk field list` / `nx-sk field describe` 只讲用户/agent 用得上的字段业务知识**（`src/modules/fields/service.ts`）：
  - `field list` 总览去掉「三层结构（src/shared / core / web 目录落点）」「注册表（FIELD_MANIFESTS / FIELD_BEHAVIOR /
    FIELD_SEAL / FIELD_UI）」等源码实现说明；保留字段系统总览（条目/字段模型、Peek 子页、通用 CLI）与 26 种字段短描述。
  - `field describe <类型>` 去掉「三层落点」（shared/core/web 路径）与 JSON 里的 `layers` / `hooks` / `architecture`，
    只留类型、显示名、短描述、长描述（完整字段手册）、专属子命令；`--json` 输出同步收敛为 `type/label/short/long/subcommands`。
  - 同步 `field.list` / `field.describe` action summary、随包手册 `assets/nx-sk/references/A04-字段使用SOP.md` 与单测
    （新增回归断言：输出不含 `src/`、`FIELD_*`、`三层结构`、`hooks` 等源码知识）。

## [Unreleased] - 2026-12-28 交给 DSH 的会话工作目录默认 nx-sk 工作目录 + workDir 插件配置（任务 #189）

### Changed

- **交给 DSH 的会话工作目录可配置，默认 nx-sk 的工作目录**：
  - `packages/dsh-nx-sk/lib/index.js`：新增插件配置项 `workDir`（支持 `~` 与相对路径，覆写默认值）；
    缺省解析顺序 `workDir` → `nxSkBin` 推出的仓库根 → 插件所在仓库根（须含 `bin/nx-sk.mjs`，npm 装包形态不误判）
    → `nxSkHome` / `NX_SK_HOME` / `~/nx-sk`；`/nx-sk-plugin/info` 返回 `workDir`，原 `cwd` 改名 `hostCwd` 仅作诊断。
  - `packages/dsh-nx-sk/lib/client.js`：浏览器半边在 `loadInfo` 缓存 `workDir`，新建 DSH 会话时
    `ctx.remote.session.create({ cwd: workDir })`（只设起始目录，仍不传 `workspaceId`、不绑工作区；完全权限不变）；
    未拿到 `workDir` 时退回 `create({})`。同一 entryId 复用旧会话的逻辑不变（旧会话保留原目录）。
- 文档与测试同步：`packages/dsh-nx-sk/README.md` 配置/桥协议说明；client / host / 根单元测试覆盖
  `workDir` 默认值、配置覆写、`~` 展开与非仓库安装的回退链。

## [Unreleased] - 2026-12-28 左侧栏基础配色改为 #f9fafb（任务 #188）

### Changed

- `src/web/frontend/styles/tokens/sidebar.css`：`--sb-bg` 由 `#f9f8f7` 调为 `#f9fafb`（rgb(249, 250, 251)），
  左侧导航树底色略偏冷，与主内容 `#ffffff` 区分更干净；侧栏其他状态色（`--sb-hover` / `--sb-selected` 等）不变，
  `--mid` 在 `--sb-bg` 上仍满足 AA 对比度（≥ 4.5:1）。

## [Unreleased] - 2026-12-28 交给 DSH 默认完全权限/不限制工作区 + 同条目复用会话 + 全字段默认槽位（任务 #187）

### Changed

- **交给 DSH 的任务默认完全权限、不限制工作区**（`packages/dsh-nx-sk/lib/client.js`）：
  - 新建会话 `ctx.remote.session.create({})`——不再取首个 workspace 传 `workspaceId`，用 dsh 默认目录；
  - 建好/复用会话后调 `ctx.remote.permissionPresets.set({ sessionId, preset: 'danger-full-access' })`
    （沙箱 `danger-full-access` + 审批 `never`，即「完全权限」；预设表改名时按 catalog 的
    Full access / 完全权限显示名兜底），插件 `inject` 增加 `remote:permissionPresets`、去掉 `workspaces`。
- **同一 entryId 追加发布任务优先复用上次会话**：nx-sk 前端把 `entryId` 随 `nx-sk:dsh:prompt` 传给宿主，
  宿主用 `localStorage`（`dsh-nx-sk:entry-sessions`）记「条目 → 上次 sessionId」；再次发送直接向旧会话
  `session.prompt` 追加任务（`reused: true`），旧会话不可用才回退新建并更新映射；ack 回带 `reused`，
  前端 toast 区分「复用已有会话」。
- **所有有 scenario 的字段默认都有「交给 DSH」，不再逐字段注册**：
  - `shared/fieldScenario.ts` 新增 `fieldScenarioAvailable(def)`（非密文字段均有业务场景提示词——专属 SOP
    或通用写回口径；密文按设计不给）；
  - 块头「⋯」公共菜单新增「交给 DSH（业务场景）」（`BlockShell` 从页面注入的 `actions.dsh` 读，
    仅在 DSH 面板里提供；普通网页端不出现）；Peek 头部按钮同一判据自动出现；
  - `buildFieldScenarioPrompt` 抬头按字段类型区分（source 保留领取/回写 source 口径，其余字段用通用写回口径）；
  - 条目页新增统一的 `sendFieldSceneToDsh`（与「业务场景复制」共用 `fieldScenarioArgs`），覆盖所有字段类型。
- 文档同步：`packages/dsh-nx-sk/README.md` 的桥协议 / 入口 / 发布链路说明。

## [0.49.0] - 2026-12-28 汇总 #178–#186 未发布改动 + dsh 插件发布为 `dsh-nx-sk` + 全链路 npm 发布

### Changed（发布链路）

- 根包 `nx-sk` 版本 0.48.0 → 0.49.0；`packages/dsh-nx-sk` 以 npm 包名 `dsh-nx-sk` 0.1.0 首发。
- `.github/workflows/npm-publish.yml` 同一推送链路发两个包：根包 `nx-sk` 照旧（打 tag `v<ver>` +
  `npm publish --provenance`，版本已存在则跳过）；追加 `dsh-nx-sk` 的「版本已存在则跳过 →
  `npm publish ./packages/dsh-nx-sk --provenance --access public`」两个步骤，两个包各自幂等。
- 发布前增加 `pnpm run test:dsh`（dsh 插件 client / host / enable 套件；本机无 dsh 时集成用例自动跳过）。
- 本次发布包含 0.48.0 之后所有 `[Unreleased]` 段：source 业务场景与命令面板、html-hub 长数据/文件链接、
  侧栏交互与字段自描述、dsh 0.4 插件接入/一键启用/发布与开发期始终用最新（#178–#186）。

## [Unreleased] - 2026-12-28 dsh 插件以 dsh-nx-sk 发布到 npm + 开发期三端始终用最新（任务 #186）

### Changed

- **`packages/dsh-nx-sk` 包名 `@nx-sk/dsh-nx-sk` → `dsh-nx-sk`（按 npm 包名发布）**：去掉 `private`，
  `files` 收敛为 `lib/` + `cordis.patch.yml` + `README.md`，补 `keywords` / `repository.directory` /
  `homepage` / `bugs`。三个名字保持一致：`package.json` name、`cordis.patch.yml` 的 `name:`、
  `lib/client.js` 的 `window.__ModuleLoader__.load({ id })`；info 路由返回的 name 同步。
  守门测试钉死三处同名与非 private。
- **enable.mjs（`pnpm run enable:dsh`）**：
  - 迁移旧包名：profile 里装着 `@nx-sk/dsh-nx-sk` 时先 `dsh plugin remove`（package.json 备份成
    `.bak`）再装新包；同名但非本仓库 link 的形态（registry / tarball）也先 remove——pnpm add
    <本地目录> 遇到 package.json 里已有的同名依赖会把 spec 当 registry 名拉取 → 404（实测踩坑）。
  - dump-config 验证升级为「恰好一条 `- id: nx-sk-dsh`」：重复挂载直接报错并指向旧包名残留。
  - 已 link 到本仓库（`link:` 指向本仓库目录）时跳过 add——build 链路不重装。
  - 新增 `--auto`（build 链路）：只在 profile 已存在且装过本插件时动手（把非 link 形态改回
    link 本仓库）；没 profile / 没装过 / 半成品 profile（缺 pnpm-workspace.yaml）一律跳过不落盘；
    失败降级为警告，永不挡构建。
- **build 链路（`pnpm run build`）**：末尾追加 `enable:dsh --auto` 与 `node bin/nx-sk.mjs --direct skill install --auto`
  ——每次构建后，dsh 插件 profile 与 agent skill 目录都自动指回本仓库最新产物（用仓库内入口 + `--direct`
  绕开还在跑旧 dist 的面板代理，CI/全局 shim 未装时 build 同样能过）。
- **发布链路（`.github/workflows/npm-publish.yml`）**：push main 时同一 workflow 依次发布根包 `nx-sk`
  与插件 `dsh-nx-sk`（各自「npm 上已有该版本则跳过」，带 `--provenance`）；发布前跑 `pnpm run test:dsh`。
- **`skill install` 新增 `--auto`**（`src/modules/skill/`）：静默同步本机 agent 手册——目标是软链
  或副本与 `assets/nx-sk` 一致时跳过；副本过期按 force 语义同步；比对/同步失败降级为 skipped
  带原因，**永不抛错**（build 链路不挡）。

### Fixed

- pnpm 9 `add <本地目录>` 在 package.json 已有同名依赖时把 spec 当 registry 名拉取（404）——
  enable.mjs 的迁移顺序钉死为先 remove 再 add。

## [Unreleased] - 2026-12-28 dsh 插件补一键启用路径（任务 #185）

### Added

- **`packages/dsh-nx-sk/scripts/enable.mjs`（`pnpm run enable:dsh`）**：一条命令把 nx-sk 插件装进 dsh profile 并逐项自检，回答「如何启用」。幂等：核对 dsh 版本满足 `engines.dsh` → profile 不存在时按 `web` 模板新建 → `dsh plugin --profile <name> add -w <本包>`（依赖里已有就跳过）→ `--dump-config` 验证出现 `- id: nx-sk-dsh` → 查仓库 `dist/web` 前端含「交给 DSH」按钮标记（`data-dsh-send`）→ 查 PATH 上 `nx-sk` CLI（autoStart 靠它拉起 serve）。每步打印 ✔ / ⚠ / ✘；支持 `--profile` / `--dsh-home` / `--dry-run`。
- `packages/dsh-nx-sk/tests/enable.test.mjs`：临时 `DSH_HOME` 里真跑启用脚本——首次启用后 profile 的 dependencies 与 bundles 均含本包、dump-config 通过；幂等复跑跳过 add；`--dry-run` 不落盘。

### Changed

- `packages/dsh-nx-sk/README.md` 顶部新增「启用（一条命令）」小节；根 README 目录表补 `pnpm run enable:dsh`。

### Fixed

- **Windows 上 autoStart 经 shell 垫片拉起 nx-sk 后，卸载 / 宿主退出只 kill 了 `cmd.exe` 包装，真正 `nx-sk serve` 留在后台占着端口**（默认 `cli: 'nx-sk'` 就是这条路径）：`lib/index.js` 的 `stopChild` 在 shell 模式下按进程树回收（`taskkill /T /F`）；新增 `host.test.mjs` 的 `.cmd` 垫片回归用例，卸后端口上不能再有 serve。
- `scripts/e2e.mjs` 的测试 profile 标记 `welcomeNoticeVersion` 已读：dsh 0.4 的「预览版说明」欢迎弹窗会盖住 nx-sk 面板，导致点不到 source 字段（与 #184 起 e2e 在部分环境超时的现象一致）。

## [Unreleased] - 2026-12-28 接入 DeepSeek Harness（dsh 0.4）：nx-sk 作为 dsh Web 插件 + source 任务交给 DSH（任务 #184）

### Added

- **`packages/dsh-nx-sk/`（`@nx-sk/dsh-nx-sk`）**：DeepSeek Harness 0.4 的 nx-sk 插件包（只做 Web 注入，不做桌面端）。
  - Host 半边 `lib/index.js`：注册同源路由 `GET /nx-sk-plugin/info`（owner only）返回 nx-sk 地址 / CLI / 状态；`nxSkUrl` 不可达且 `autoStart` 时自动拉起 `nx-sk serve`（`nxSkBin` / `nxSkHome` / `startTimeoutMs` 可配），卸载与进程退出时回收子进程。
  - 浏览器半边 `lib/client.js`（手写 lazy-CJS bundle，无构建步骤）：模仿 dsh 自带「独立页面控制」插件（`dsh-client-ui-plugin-manager` 的 Plugins 页、`dsh-client-ui-schedule` 的自动化任务页、`dsh-experimental-client-ui-forge` 的 Review 页）的注入点，注册 `main`（keyed `nx-sk`）+ `sidebar.panellist`（id `nx-sk`，`order: -10` 排最前），激活时 `ctx.layout.selectPanel('nx-sk')` 让打开 dsh Web 默认落在 nx-sk 面板；`main` 是一层薄壳（状态条 + `iframe[data-nx-sk-frame]` `?embed=dsh` + 错误重试），**完整复刻 nx-sk UI**（同一份前端，改一处两边同时生效）。
  - 跨源 postMessage 桥：`nx-sk:dsh:prompt` → `ctx.remote.session.create` + `ctx.remote.session.prompt`（**不切到 dsh 对话页**：dsh 只当 nx-sk 的 AI 内核）→ 壳轮询 `nx-sk:dsh:refresh`（1.5s，最多 2 分钟）让 source 状态自己刷新。
  - `cordis.patch.yml` 一行 `insert`（`id: nx-sk-dsh`）+ `dsh.client` manifest + `engines.dsh: >=0.4.0-0 <0.5.0`；README 写明安装（`dsh plugin --profile web add -w ./packages/dsh-nx-sk`）、配置、测试。
- **nx-sk 前端「交给 DSH」**（`src/web/frontend/util/dshBridge.ts`）：只在 dsh 面板（`?embed=dsh` 且非顶层窗口）启用；提示词 = `fieldScenarioText` 字段业务场景（与「业务场景复制」同一份）+ 可选的「本次优先处理的任务」。
  - 资料袋 Peek 头部第三颗按钮「交给 DSH」（`SendFieldScenarioToDshButton`，`[data-dsh-send="field"]`）——整字段场景；
  - source 命令面板「交给 DSH 处理」（`.cmd-panel-dsh` / `[data-dsh-send="task"]`）——带当前任务的 id 与原命令；单独打开 nx-sk 网页时两颗按钮都不出现。

### Changed

- **条目页对 `REFRESH_EVENT` 的刷新改为非破坏性**（`pages/entries/index.tsx`）：草稿干净时整条重读；有未保存改动时只合入不脏的字段、保住脏字段的草稿——后台 agent 回写 source 状态时自动刷新不会冲掉正在编辑的内容。

### Tests

- `packages/dsh-nx-sk/tests/host.test.mjs`：info 路由权限（owner 200 / 非 owner 403 / 非 GET 405）、`autoStart` 真拉起隔离 nx-sk 并卸载回收、URL 归一化。
- `packages/dsh-nx-sk/tests/client.test.mjs` + `tests/unit/dsh-nx-sk.test.mjs`：包声明（bundle patch / client manifest / engines）、bundle 注册 `main` + `sidebar.panellist`、`sendPrompt` 契约（create + prompt，不切对话页；失败抛错）。
- `packages/dsh-nx-sk/scripts/e2e.mjs`：真实 dsh 0.4.0-rc.1 Web + 真实 nx-sk Web + 本地 OpenAI 兼容假模型 + 无头 Chrome；断言点「交给 DSH 处理」后留在 nx-sk 面板、假模型收到场景提示词并走 pwsh 工具调用执行 `nx-sk task mark`、source 任务 `done` + 结果回写 + 原文不改、界面自动刷新为「已执行」。

## [Unreleased] - 2026-12-26 删除默认条目整套链路；source 业务场景补字段 SOP（任务 #183）

### Removed

- **默认条目（`settings.defaultEntry`）整套链路删除**：需求已全部通过 source 提交，提交时就知道条目，不再需要「当前工作条目」这个隐式回落。
  - settings：`SCHEMA` / `SETTING_KEYS` / `coerceDefaultEntry` / `defaultSettings` / `StoreSettings` 去掉 `defaultEntry`；旧库读取时 `normalize` 退役该键（与 `navGroups` 同批清掉），`setting set defaultEntry=…` 报未知设置项。
  - 定位：`src/core/default-entry.ts` 删除（上下文逻辑并入 `src/core/status-context.ts`），`resolveEntryOr` / `defaultEntryOf` / `defaultEntryRef` 全部去掉；条目、source、hub、dbdesign、mindmap、tree 一律用 `resolveEntry`，省略 `<ref>` 直接报「缺少条目定位 / 缺少参数」，**不再有静默回落**。
  - 面板：删 `util/useDefaultEntry.ts`、目录栏行尾置顶图钉与右键置顶项、条目「更多」里的置顶项、设置页「默认条目」下拉；`.sb-pin-toggle` / `.sb-add.on` 样式与 `pin` 图标一并移除。
  - `status`：去掉默认条目锚点，改为**全库概览**（根条目广度优先，按 `entryScopeLimit` 截断并说明还剩多少）+ 显式条目提示词；`/api/status` 不再下发 `defaultEntry` / `ancestors` / `isDefault`。
  - 动作参数：hub / rive / blender / dbdesign / mindmap 的 `--entry` 标为必填；entry / source / context 等原先可省略的 `<ref>` 标为必填。

### Changed

- **source 业务场景（`shared/fields/source/scenario.ts`）**：删除「切默认条目」步骤与纪律，改为「所有命令都显式带条目 id」；补字段 SOP 提醒——不确定用哪种字段时先 `nx-sk field list` 看全部字段类型的短描述（desc），再 `nx-sk field describe <类型>` 拿长描述（完整字段手册）与专属子命令，并照着 `nx-sk entry fields --entry <条目> --json` 的现有字段动手；修正 `entry fields` 示例语法（`--entry <条目>`）。
- 同步 README / SKILL.md / A01–A04 / B05 / B11 / B12 / B14 / B18–B21 与字段长描述生成物（`gen-field-describe`）；dbdesign 评论提示词缺 entryId 时由「默认条目」改为「未指定条目」。

### Tests

- 重写 `tests/unit/status.test.mjs`（无 `defaultEntry`、老库退役、`status` 全库概览截断、省略 `<ref>` 一律报「缺少条目定位」）。
- 删除 `tests/web-pin.mjs` 并从 `test:web` 移除；`tests/smoke.mjs`、`tests/unit/field-scenario.test.mjs`、`tests/web-field-scenario.mjs`、`tests/unit/retired-settings.test.mjs`、`tests/unit/dbdesign.test.mjs` 同步。

## [Unreleased] - 2026-12-26 修复 html-hub 深链无法显示：演示级 long-data 链接丢失自愈 + v18 修复迁移（任务 #182，反馈第 3 轮）

### Fixed

- **html-hub 深链 `#/entries?entry=<id>&peek=<字段 key>` 打开只看到空画廊 / 空编辑器**：v17 之后被旧版本常驻进程 / 缓存旧前端按 v17 前形状回写的字段值丢了演示级 `data` 链接（风格 slots 也成了空），内容其实还留在归属字段值行下同名的卡片级 long-data 里。
  - `compactHtmlHubValue`：没有（或失效的）`data` 链接的演示按 `ext.name` 认领归属下同名的卡片级 long-data（复用 id 与内容、有内容的优先），绝不把真实内容当孤儿清掉。
  - 新增 schema v18 修复迁移（无 DDL）：对所有 html-hub 字段值重跑 compaction，按演示名认领同名卡片级长记录，补回 `data` / `sig` / 各风格 `historyCount`，内容不丢。
  - `writeStore` 写前版本闸：库的 `schema_version` 比本程序新时抛 `StoreTooNewError`，旧进程不能回写更新版本的库。
  - 面板画廊：演示既没有 `data` 链接也没有内联内容时显示「长内容链接缺失」提示，不再混成「还没有代码」的空预览。
  - 同步 `docs/long-data.md`、`docs/behavior-parity.md`、`db/version.ts` 的版本注记。

### Tests

- `tests/unit/long-data.test.mjs`：丢失 `data` 链接的演示按 `ext.name` 认领同名卡片级长记录（不删不新建、内容可 hydrate）；v17→v18 修复迁移；写前版本闸拒绝向更新版本的库写入。
- 新增 `tests/web-hub-repair.mjs`（入 `test:web`）：深链 `#/entries?entry=<id>&peek=<字段 key>` 直达 Peek 画廊；旧形状回写后启动跑 v18 修复，点开卡片显示原始源码并渲染预览。
- `tests/unit/db-migrator-v16.test.mjs` 的版本 / 步数断言同步到 v18（11 张表不变）。

## [Unreleased] - 2026-12-26 html-hub 长数据粒度改为「一张入口卡片一条」（任务 #181，反馈第 2 轮）

### Changed

- **html-hub 长数据分片粒度：一套风格一条 → 一张入口卡片（一个演示）一条**（`field_data_long`，`ext.kind = html-hub/demo`）：
  - 字段 JSON 只在演示上留 `data: "long-data:<id>"` + `sig`（整张卡片 payload 的内容指纹）；风格只留元数据（`name` / `desc?` / `link?` / `historyCount`）。
  - 一条 long-data 的 `value` = 该演示下全部风格的 `{ name, slots, history }`；`ext` = 卡片身份（`name` / `label` / `styleCount` / `historyCount`）+ 各风格的 `sizes` / `historyCount`（`html-hub list` 简报仍只读 ext，不读 value）。
  - `compactHtmlHubValue` 合并纪律：有内联内容的风格以本次为准，否则沿用已存长记录里同名风格（纯紧凑回写不误清空）；payload 只列当前存在的风格（删风格只改 payload，删演示删那一行）；v17 第一版按风格分片的存量写入时折叠成卡片级一条、读时 hydrate 兜底。
  - 新增 `html-hub get --demo --all-styles`（svg-hub 同构）：一次读整张卡片（该演示下全部风格源码 + 历史快照）。
  - 面板 Peek：点开画廊卡片才按演示的 `data` 链接取整张卡片内容（全部风格），同卡片内切风格不再请求；编辑 / 保存链不变，落库仍由服务端压回紧凑值。
- 同步 `docs/long-data.md`、`B19-HTML原型库`（并重新生成 describe 长描述）、html-hub scenario / manifest、README / SKILL / `docs/behavior-parity.md`。

### Tests

- `tests/unit/long-data.test.mjs` 改为卡片粒度契约：一个演示一条 long-data（`ext.kind = html-hub/demo`、演示级 `data` 链接、payload 含全部风格）、`--all-styles`、删风格只改 payload / 删演示删行、纯紧凑回写不覆盖、v17 第一版存量折叠不丢内容、字段历史完整快照恢复。
- `tests/unit/hub-file-link.test.mjs`、`tests/web-hub.mjs` 同步改为演示级 `data` 链接与「点卡片加载整张卡片」断言。

## [Unreleased] - 2026-12-26 内置长数据区 field_data_long + html-hub 紧凑字段值（任务 #180）

### Added

- **schema v17：`field_data_long` 内置长键值对区**（`long-data:<id>` 定位，像附件库但数据在 DB 内）：
  一条记录 = `id` + 归属 `field_data_id`（字段值行）+ `value`（长值）+ `ext`（类型专属 JSON 元信息）+ 时间戳；
  不做版本管理。新增 `long-data` 模块 CLI/HTTP 同源 `get`（`--meta-only`）/`list`（按 `field-data-id` + `--limit/--offset` 分批，默认不取 value）/`put`/`rm`。
- **html-hub 长内容分片**：字段 JSON 只留演示 / 风格元数据与每风格 `data: "long-data:<id>"` 链接（一条 long-data = 一套风格：slots + 编辑历史）、`historyCount`、`sig` 内容指纹；长内容统一在 `writeStore` 落盘前压成紧凑形状（只有链接不覆盖原长记录），`entry get/list` 不再下发大字段正文。存量 html-hub 值由 v17 迁移搬进 long-data。
- **按链接按需读**：`html-hub get --demo --style` 按链接 hydrate 并返回完整历史快照；`html-hub list` 只读 long-data 的 ext（sizes / historyCount）；面板画廊只读元数据（未加载卡片显示「点击打开查看预览」），点开某套风格才取详情并合并本地视图，保存仍写回原字段由服务端压回紧凑值。
- **字段历史仍存完整快照**：`field_history.value` 对 hub 字段写入完整水合文档，`restoreFieldVersion` 恢复时重新拆回 lite 值 + 长行（long-data 自己不做版本）。
- 新增 `docs/long-data.md`；同步 `B19-HTML原型库`、html-hub scenario、`field describe` 长描述、README / SKILL / `docs/behavior-parity.md`、CHANGELOG。

### Tests

- 新增 `tests/unit/long-data.test.mjs`：定位符归一、long-data CRUD/分页/默认不带 value、html-hub 字段 JSON 紧凑且一套风格一条 long-data（owner=field_data_id）、get hydrate、字段历史完整快照恢复、v17 存量迁移、紧凑回写不覆盖原长记录。
- 更新 `hub-file-link.test.mjs`（raw 值只留 link + data 链接 / 历史计数）、`db-migrator-v15/v16`（v17 表数/版本）、`action-manifest`（137 条 action）、`web-hub.mjs`（画廊占位 → 点击按需加载）。

## [Unreleased] - 2026-12-26 source 始终展开 + Peek 页提交/编辑任务 + 命令面板按钮去歧义（任务 #178）

### Changed

- **source 字段卡片模式始终展开**：去掉「空 source 折叠成一行 + 点『写入』才出现输入框」的折叠态，输入框（含「原始资料」入口 / 清单箭头 / 发送）始终可见，直接就能输入。
- **命令面板按钮不再是一排难懂的纯图标**：人工标记改为带文字标签的按钮（已执行 / 执行失败 / 待领取 / 草稿 / 删除）；「编辑任务」是独立的明确按钮；`source-view-head` 的铅笔不再与任务标记的铅笔混淆（命令条目编辑统一走命令面板的「编辑任务」）。
- **Peek 页可提交任务**：资料袋 Peek 左栏写作区新增「文字 / 任务」切换——任务模式回车即提交一条命令任务（自动补 `nx-sk ` 前缀、状态待领取、记 `ackAt`、立刻落盘并选中），不再只能提交普通文本；左侧清单的状态标覆盖全部状态（草稿 / 待领取 / 已执行 / 执行失败 / 已删除）。
- **Peek 页可修改当前任务**：命令面板「编辑任务」进入内联编辑（保存即落盘；已执行 / 失败 / 软删的任务改原文后回到待领取并清空旧结果）；新增 CLI `task update <条目> <itemId> --command "..."`（HTTP `PATCH /api/entries/:ref/source-commands/:item`，含 `--dry-run`）；任务历史新增「修改任务」事件。

### Refactor

- `source/index.tsx` 写作区拆到 `PastePane.tsx`、任务编辑纯函数抽到 `taskEdit.ts`，主文件回到 800 行以下，并从 `eslint-line-budget.json` 移除该文件的登记。

### Tests

- `tests/unit/source-task.test.mjs` 补 `task update`：pending 保状态、done/failed/deleted 回到待领取并清结果、无变化 skipped、dry-run 不落盘、非命令/不存在/空命令报错、历史记修改事件。
- `tests/web-source-command.mjs` 补 Peek 提交任务（文字/任务 tab）与「编辑任务」落盘断言，并更新标记按钮文字标签断言；`web-source-hints` / `web-field-ref` / `web-peek-route` 同步改为始终展开（不再点折叠条「写入」）。
- `tests/unit/action-manifest.test.mjs` action 总数 132 → 133；`field-scenario` 锁定 source 场景含 `task update`。

## [Unreleased] - 2026-12-26 html-hub 支持文件链接模式（任务 #177）

### Added

- **html-hub 两种源码模式并存**：
  - **内联模式**（原有行为不变）：HTML / CSS / JS 直接写进字段 JSON 的 `styles[].slots`；
  - **文件链接模式**（新增）：风格上记 `link: {html, css?, js?}`（相对 `~/nx-sk/html-hub/` 的路径，**与附件中心 `~/nx-sk/files/` 并列**的目录），一个演示 = 一个 `.html` 文件，复杂场景 = 一个目录组（`index.html` + css/js）；面板里可选单文件或整目录。
- **新增命令**：`html-hub add --file <本地 html 或目录>`（导入到 `~/nx-sk/html-hub/<演示名>/` 并建链接演示；`--file` 与 `--code-*` 互斥）、`html-hub link`（已有演示/风格切到文件链接；已在根目录内的相对路径直接引用不复制）、`html-hub unlink`（文件内容落回 JSON slots 并去掉 link）、`html-hub file`（只读信息 + HTTP 原样流）。`get` 按链接读盘并返回 `mode` / `link` / `fileRoot` / `missing`；`put` 与 `history restore` 在文件链接模式下写回本地文件（照常进编辑历史）；`list` / 整份 `get` 的简报带 `mode` / `link` 与按链接算出的大小；`style add --copy-from` 可从文件链接风格复制成内联源码。
- **预览原样流**：新增 `GET /api/html-hub/files/:path*`（路由 `:name*` 末尾通配支持嵌套路径），只服务 `~/nx-sk/html-hub/` 内文件（拒绝 `..`/盘符/符号链接逃逸），同级 css / js / 图片按相对路径解析；面板画廊与工作台的文件链接风格用该 URL 预览（仍 `sandbox="allow-scripts"`，不给 `allow-same-origin`），编辑区只读并显示链接提示条。
- **业务场景与手册**：`html-hub` 的 scenario 明确指出两种模式、`--file` 工作流与 `~/nx-sk/html-hub/`（与附件中心并列）位置；同步 `B19-HTML原型库`、`field describe` 长描述（重新生成）、README、SKILL.md、`docs/field-notion-ux.md` §24、`docs/behavior-parity.md`。

### Tests

- 新增 `tests/unit/hub-file-link.test.mjs`：路径归一 / 越界拒绝 / link 解析、纯算子（内联↔链接与历史）、scenario 文案、单文件 `add --file`（连带引用的 css/js 导入、按链接读盘、`put` 写回文件进历史、`history restore` 写回、`unlink`、`--file` 与 `--code-*` 互斥）、目录组 `link --file`、根目录内已有文件直接引用、svg-hub 仍不支持 `--file`、预览通配路由解析。
- `tests/web-hub.mjs` 增补文件链接用例：画廊/工作台 iframe 走原样流（相对 style.css / script.js / pic.svg 生效）、只读提示条与只读源码、越界/缺失流检查。
- `tests/unit/action-manifest.test.mjs` action 总数 129 → 132（新增 link / unlink / file 三条）。
- `pnpm run lint` / `typecheck` / `build` / `test:unit`（515 通过）/ `test:smoke`（53 项通过）/ `node --test tests/web-hub.mjs` 全绿。

## [Unreleased] - 2026-12-26 侧栏：去掉选中行左侧竖条 + 树顶「收起全部条目」竖排 >><< 图标（任务 #176）

### Changed

- **选中指示器去掉左侧 accent 竖条**：删掉 `.sb-ind::before`（3px 竖线），选中态只留整行底色药丸（`--sb-selected` / 叶子 `--sb-selected-leaf`），滑动过渡与几何口径不变。
- **新增「收起全部条目」图标钮**：`SbCollapseAllIcon`（`sbParts.tsx`，上下两枚指尖相对的 chevron = 竖排 `>><<`）挂在树顶工具行「新建条目」右侧（`.sb-collapse-all`），点一下折叠所有目录只剩根行；没有展开目录或搜索过滤时置灰（搜索时展开态由结果接管）。
- **展开态持久化口径补齐**：`loadExpandedKeys()` 从「读不到当空数组」改为「读不到返回 `null`」——「从没落过盘 → 首次默认全展开」与「用户主动收起全部 / 收起最后一个目录 → 落盘 `[]`」区分开：收起全部后刷新仍保持全收起，数据刷新也不会再把用户收起的目录重新撑开。

### Tests

- 新增 `tests/web-sidebar-collapse.mjs`（真 serve + Playwright 隔离数据目录）：指示器 `::before` 不存在且药丸仍对齐选中行、图标钮存在且为竖向两段 chevron、点收起全部后只剩根行且落盘 `[]`、刷新保持全收起、点父目录行只展开当层且孙行仍收起、搜索时按钮置灰；`test:web` 清单收编。
- `tests/unit/sb-tree-data.test.mjs` 补 `loadExpandedKeys`：没落过盘 / 坏 JSON / 隐私模式 → `null`，落盘 `[]` → `[]`。

## [Unreleased] - 2026-12-26 侧栏交互质感：滑动指示器 / 平滑折叠 / 手风琴展开 / 轨上浮出菜单 / 拖拽让位（任务 #175）

对照视频《同样是侧边栏，为什么差这么多？》的六条交互逐项核对并补齐（⑤ 拖拽调宽沿用既有三段手感）：

### Added

- **① 滑动式选中指示器**：目录树选中行与底部工具页当前项共用一块 `.sb-ind` 高亮药丸（`--sb-selected` 底 + 左侧 accent 细条），切换选中时沿列表平滑滑动（`SbIndicator.tsx`：从选中行 rect 换算出 `transform / width / height`，过渡交给 CSS；展开/收起动画期间跟随重测，选中行消失时卸载、重新出现直接落位）。逐行选中底改透明，交给药丸承载。
- **② 平滑折叠侧边栏**：展开 ↔ 收起改走宽度过渡（`.sb-anim` 220ms + 内容淡出 / 淡入，`useSidebarMotion.ts`），右侧内容随 flex 宿主宽度同步伸缩；`prefers-reduced-motion` 时直接切态。
- **③ 手风琴式导航**：目录展开的子行逐个错落淡入上浮（`.ant-tree-treenode-motion` 子行 0–120ms 阶梯延迟），展开箭头旋转与高度过渡统一成快起慢停缓动；下方内容继续由 antd collapse motion 自然让位。
- **④ 浮出式菜单**：收起为 52px icon 轨后，悬停 / 点击轨道「目录」直接把同一个 `aside` 以 `.sb-float` 浮层浮出（不改持久化的 `collapsed` 三态），点条目直接跳转并收起，浮层头部「展开侧栏」才固定回布局。
- **⑥ 拖拽排序让位**：拖起的源行半透明（`.sb-dragging`），落点以下各行带过渡整体下移让出空位（`translateY(源行高)`）；落点判定改用拖拽开始时的布局几何（`sbDragDrop.ts` 纯函数），让位位移不改变命中基准；同时拦掉 rc-tree 自己的 dragenter/dragover 状态更新（它会重渲 DOM，把让位视觉与落点类一起抹掉）。落点三区语义与落库结果不变。

### Changed

- `appSidebar/index.tsx` 按职责拆分：副标题与展开态落盘 → `sbTreeData.ts`，右键菜单清单 → `sbMenus.ts`，拖拽落点判定 → `sbDragDrop.ts`，小零件（展开箭头 / 工具图标 / 搜索结果组）→ `sbParts.tsx`，三态动效与轨上浮层状态 → `useSidebarMotion.ts`；主文件 801 → 725 行（回到 800 提醒档以下），`eslint-line-budget.json` 删除该文件登记。

### Tests

- 新增 `tests/unit/sb-drag-drop.test.mjs`（三区 / 越界 / 让位起点）、`tests/unit/sb-tree-data.test.mjs`（副标题判定与防环）、`tests/web-sidebar-motion.mjs`（真 Chrome：指示器对齐与过渡、折叠中途宽度与收轨、悬浮 / 点击轨道浮层、拖拽让位与落库重排），并加入 `test:web`。
- `pnpm run lint` / `typecheck` / `build` / 单测 / `web-sidebar-motion` 与既有侧栏相关 web 套件（`web-sidebar-cursor` / `web-pin` / `web-no-entry-list` / `web-ide-shell`）全绿。

## [Unreleased] - 2026-12-26 侧栏点击父目录行自动展开/折叠（任务 #63）

### Changed

- **点父目录行 = 展开/折叠切换**（此前点行只选中打开，展开得去点左边的小三角或右键菜单）：`onSelect` 里对 `hasChildren` 的节点走与 caret 同一套 `toggleExpand`——点已展开的目录行收起、点已折叠的目录行展开；条目本身仍同时被打开（选中、祖先链高亮、URL 跳转均不回归）。搜索过滤时跳过（此时 expandedKeys 由搜索接管，行点击不掺和）；叶子行不受影响。折叠时 antd 会对已选行做选中清空，打开条目的口径不受影响（再点已选节点仍重新打开）。

### Tests

- 新增 `tests/web-sidebar-expand.mjs`（真 serve + Playwright 隔离数据目录）：钉点父目录行折叠、再点展开、caret 单次 toggle 不被行点击双重触发、叶子行不碰展开态；`test:web` 清单收编。

## [Unreleased] - 2026-12-26 迁移 nx-ft 的 rive / blender 为两种新字段（任务 #61）

### Added

- **新增 `rive`（Rive 动画）与 `blender`（Blender 建模）两种字段**，按 nx-sk 三层同名目录落地（shared / core / web），字段类型从 24 种扩到 26 种；值模型是迁移自 nx-ft 二进制资产域的自描述 JSON：多资产 × 多风格 × 编辑历史（最近 5 条），每套风格持一个 base64 资产引用（`format:'base64'` / `filename` / `mime` / `size` / `dataBase64`，base64 上限 16 MB）。
  - `rive` 收 `.riv`，`blender` 收 `.glb` / `.blend`；面板画廊 + Peek 工作台复用 hub 风格，载入走文件选择器，绝不在文本域里编辑 MB 级 base64。
  - 预览在 opaque-origin 沙箱 iframe 里从 CDN 加载 `@rive-app/canvas@2.61.0`（动画自动播放）与 `three@0.160.0`（`.glb` 用 GLTFLoader + OrbitControls 真 3D 渲染），`.blend` 如实降级为元信息 + 导出 `.glb` 指引；不往 nx-sk 引入 `@rive-app/canvas` / `three` 重依赖，离线时预览提示不影响存取。
  - CLI / HTTP 同源 22 个装饰式 action（每字段 11 个）：`list / get / add / put / update / rm / style add|switch|rm / history list|restore`；`get --out` 导出原件，列表与 get 默认只出元信息，绝不打印 `dataBase64`。
  - 新增用户手册 `B20-Rive动画`、`B21-Blender建模`，长描述由 `scripts/gen-field-describe.mjs` 生成；同步 SKILL.md、README、`docs/field-notion-ux.md` §25–26、`docs/field-architecture.md`、action 清单单测。
  - 新增 `tests/unit/binary-asset-fields.test.mjs` 覆盖值形状、纯算子、预览文档、字段行为、CLI 全链路。

## [Unreleased] - 2026-12-26 侧栏父/子目录行分层：父行更高、子行选中浅灰（任务 #60）

### Changed

- **父目录行加高、子条目行维持矮行**（参考 nx-kv 树的父/子分层，父行是主角）：rc-tree 给有子条目的行带 `ant-tree-treenode-switcher-open/-close`、叶子行带 `ant-tree-treenode-leaf`，据此拆分行的 padding——父行 `padding: 3px 0`（行高 ~30px），叶子行维持 `1px 0`（~26px），层次先从行高读出来；只动行 padding，行内图标 / 文字仍垂直居中。
- **子条目行的选中背景拆出一档浅灰**：新增 `--sb-selected-leaf`（#ebe9e6 暖浅灰，`styles/tokens/sidebar.css`），叶子行选中不再沿用父目录选中的 accent 冷晕 `--sb-selected`（#e4e7ea）——消除「当前子目录比父目录更高、背景反而更深」的无层次观感；父目录行选中色不变（任务原话「父目录 focus 颜色不变」）。
- **AA 门槛跟进**：`tests/unit/ui-readability.test.mjs` 的底色清单补 `--sb-selected-leaf`（--mid 在其上 5.23:1 ≥ 4.5）。

### Tests

- `pnpm run lint` / `typecheck` / `build` 全绿；`tests/unit/ui-readability.test.mjs` 通过。

## [Unreleased] - 2026-12-25 侧栏置顶实现收口：一份 hook、失败可见、依赖如实（任务 #57 第 2 轮）

### Changed

- **置顶（= 默认条目）的前端切换逻辑收成一份 `util/useDefaultEntry.ts`**：侧栏行尾图钉 / 右键菜单（appSidebar）与条目页「更多」菜单（pages/entries）此前各写一份「读 defaultEntryId → PATCH → toast → reload」，取值表达式也各带一遍 cast；现在统一走同一 hook，真相来源仍是落盘的 `settings.defaultEntry`（CLI / status 同一份），行为与文案不变。
- **侧栏置顶失败不再静默**：此前侧栏的切换是裸 async，PATCH 失败成为未处理的 rejection、界面零反馈；收进 hook 后统一经 guard 弹错误 toast（条目页原本就有此保护，现两处一致）。
- **侧栏四个 react-hooks/exhaustive-deps 依赖修正**：`treeData` memo 补上直接使用的 `defaultEntryId` / `toggleDefault`（此前靠 `nodeMenu` 间接兜住、一直报缺依赖）；`hitGroups` / `selectedKeys` / `openHit` 移除未使用的 `currentId` / `onGo`。lint 全仓 0 error，剩余 11 条均为既有的行数提醒档。

## [Unreleased] - 2026-12-25 侧栏树行距清零 + 父目录链加深一档（任务 #55）

### Fixed

- **删掉侧栏树行之间的 4px 间隔**：antd 5 默认给 `.ant-tree-treenode` 一个 `margin-bottom: 4px`（`treeNodePadding = paddingXS/2`），父目录链底色本来靠连续成带表达层次，行间被掏出缝隙就断成虚线了。覆盖规则 `.sb .ant-tree .ant-tree-treenode { margin: 0 }`——antd 的 hash 类在 `:where()` 里零特异性但 cssinjs 后注入，平特异性打不过，故带满前缀压掉。
- **选中条目的父目录（祖先链）背景加深一档**：`--sb-ancestor` 由 `#edefef`（accent 7% 晕，与侧栏底只差 9 个亮度单位，反馈「没有层次」）加深为 `#e8eaec`（accent 10% 晕，与 nx-kv `.trow.active` 的 `color-mix(accent 10%, paper)` 同一套口径），明显深过侧栏底、又不追平选中（`--sb-selected` accent 12%），层次链「背景 → 父目录 → 悬浮 → 选中」恢复单调。

### Tests

- `pnpm run lint` / `typecheck` / `build` 全绿；`tests/unit/ui-readability.test.mjs` 通过（`--mid` 在加深后的父目录底上 5.25:1 ≥ 4.5 AA）。

## [Unreleased] - 2026-12-25 字段自描述内容补厚：短描述成段、长描述成手册（任务 #170）

### Fixed

- **字段短描述从「一两个词的标签」改为一段话定位**：24 种字段的 `describe.short` 全部重写——讲清这个字段放什么、值是什么形状、和相邻字段差在哪（例：`date` 写清 `YYYY-MM-DD`、顶层不校验格式、只记年月用 `month`；`select` 写清 `options` 是候选不是白名单、强校验用 `table` 的 select 列）。`nx-sk field list` 改为每种字段「类型 + 显示名」一行、短描述另起一行缩进，长句不再挤成一行。
- **8 种标量字段补上完整长描述手册**：`text` / `textarea` / `number` / `date` / `month` / `bool` / `select` / `tags` 此前只有生成脚本里的一句 fallback（例：`date` 只有「日期：值形如 `YYYY-MM-DD` 的字符串标量」）；现在每种都有分小节的完整手册（值形状 / 什么时候用 / 写入 / 读取 / 面板 / 常见错），写在 `scripts/field-long-descriptions.mjs`，由 `scripts/gen-field-describe.mjs` 与 B 序列一起编进 `src/shared/fieldDescriptions.generated.ts`。
- **防回归门槛**：`assertFieldRegistry` 与单测共用 `DESCRIBE_MIN`（`short ≥ 40 字`、`long ≥ 300 字` 且必须含 `##` 小节），短描述不得只是类型标签复述；标量手册额外要求六个小节齐全且有可执行 `bash` 命令块。`field describe` 的长描述段标题改为「—— 长描述（完整字段手册）——」。
- 文档同步：`A04-字段使用SOP`、`docs/behavior-parity.md`、`docs/field-architecture.md`、CHANGELOG。

### Tests

- `tests/unit/field-describe.test.mjs`：短/长描述门槛改为 `DESCRIBE_MIN` + 小节结构断言；新增「标量字段的长描述是完整手册（值形状 / 什么时候用 / 写入 / 读取 / 面板 / 常见错 + 命令块）」。

## [Unreleased] - 2026-12-25 字段自描述 + 演示库字段 svg-hub / html-hub（任务 #169）

### Added

- **字段自描述接口**：`FieldBehavior` 新增必填 `describe`（短描述 / 长描述 / 专属子命令），24 种字段均在代码层面提供；长描述取自随包手册 B 序列（`scripts/gen-field-describe.mjs` 生成，测试对账新鲜度）。
- **`field list` / `field describe` 命令**：`nx-sk field list` 列出全部字段短描述与字段系统架构；`nx-sk field describe <类型>` 输出短描述 + 长描述 + 专属子命令 + 三层落点（`--json` 机读）。随包手册新增 `A04-字段使用SOP`（先 describe 再动手）。
- **新字段 `svg-hub`（SVG 演示库）与 `html-hub`（HTML 原型库）**：一个字段管理多个演示，每个演示可并存多套原型风格（html/css/js 或 svg/css/js 三槽位），每次保存把改动前推入编辑历史（最近 5 条）可回滚；CLI 与 HTTP 同源的 `list/get/add/put/rm/update/style add|switch|rm/history list|read|restore` 命令；面板在 Peek 子页复刻 nx-ft 布局：画廊（搜索 / 标签 / 卡片预览）↔ 工作台（左槽位编辑器 + 右实时预览可切手机/电脑视口 + 风格切换 + 历史回滚 + Ctrl+S）。
- 新增用户向手册 `B18-SVG演示库`、`B19-HTML原型库`；文档同步 SKILL.md、README、`docs/field-notion-ux.md`、`docs/field-architecture.md`、`docs/behavior-parity.md`。

### Tests

- 新增 `tests/unit/field-describe.test.mjs`（短/长描述齐全、生成物新鲜、子命令真实存在）、`tests/unit/hub-fields.test.mjs`（svg-hub / html-hub 值归一、增删风格、保存进历史、回滚、CLI/HTTP 冒烟断言）。

## [Unreleased] - 2026-12-24 visualize 卡片高于 Peek 时可上下滚动（任务 #166）

### Fixed

- **visualize 卡片超出 Peek 高度时能上下滚动**（用户原话「新添加的visual字段 iframe没办法上下滚动」）：卡片高度由卡片自己上报、沙箱 iframe 不做内层滚动，此前 `.viz-peek-body` 不滚、`.viz-frame-wrap` 作为 flex 子项又被默认 `flex-shrink: 1` 压回 Peek 可用高度并 `overflow: hidden` 裁掉下半截——卡片一高（例如内嵌一个高 https 网页 iframe）滚轮就滚不动、底部永远看不到。现在 `.viz-peek-body` 用 `flex: 1; min-height: 0; overflow-y: auto` 占满剩余高度并接管滚动，`.viz-frame-wrap` 加 `flex-shrink: 0` 保持卡片全高；底部动作条留在滚动区外始终可见。内嵌的 https iframe 仍按自身高度原生滚动（滚到尽头后滚动链自动交给外层 Peek 体）。

### Tests

- `tests/web-visualize.mjs` 新增真机用例：本地自签 https 站点提供一张 2400px 高的嵌入页，卡片内外层高度均超出 Peek，断言卡片壳不被压扁、`.viz-peek-body` 可滚、滚轮落在卡片区域能把外层滚到底且卡片底边进入可视区、嵌入页自身也能上下滚。

## [Unreleased] - 2026-12-24 visualize 卡片支持内嵌 https 网页（iframe）（任务 #165）

### Added

- **visualize 卡片片段可嵌 https 网页**：沙箱 CSP 的 `frame-src` / `child-src` 从 `'none'` 放开到 `https:`（其余保持收紧：`default-src 'none'`、`connect-src 'none'`、`worker-src` / `object-src` / `media-src` / `form-action` 仍 `'none'`，卡片自己的 fetch / XHR / WebSocket 仍断）。片段里直接写 `<iframe src="https://…" width="100%" height="480" style="border:0"></iframe>` 即可（极简卡片可以只写这一个标签，标题 / 摘要照常填）。http: / localhost / 127.0.0.1 / data: / blob: / srcdoc 的 iframe 仍被拦；嵌入页继承外层沙箱的 **opaque origin**（没有 cookie / localStorage / 登录态，也读不到卡片与宿主）；对方站用 `X-Frame-Options` / `CSP frame-ancestors` 拒绝被嵌时仍会空白。
- 卡片运行时空白判定把 `iframe` 计入可见内容：只嵌一张无 class 的 iframe 的极简卡片不会被误报「卡片是空的」。
- 场景提示词、用户向文档 `assets/nx-sk/references/B17-可视化卡片.md`、`docs/field-notion-ux.md` §22、`docs/behavior-parity.md` 同步嵌 https 网页的写法与边界。

### Tests

- `tests/unit/visualize-field.test.mjs`：断言 CSP 放行 `frame-src https:` / `child-src https:`、不放行 http:、`connect-src 'none'` 保持；场景提示词含 iframe 嵌入与三条边界（http 被拦 / opaque origin / 对方拒嵌）。
- `tests/web-visualize.mjs` 新增真机用例：本地自签 https 站点 + http 站点（证书夹具 `tests/fixtures/tls/`，零外部网络依赖）断言嵌 https 网页能加载、脚本能跑、嵌入页读不到卡片与宿主且 localStorage 不可用、http iframe 一个请求都收不到且有 CSP 拦截控制台记录、纯 iframe 极简卡片不算空白。

## [Unreleased] - 2026-12-24 条目置顶从正文视图移到目录栏（任务 #164）

### Changed

- **正文视图不再出现置顶条**（用户附图原话「正文视图不该出现顶置，应该在目录栏当中出现条目的顶置功能pin」）：删掉 `components/pinBar`（原 #70 的内容区头部「默认条目 · 子条目 · 取消置顶」条）与 `App.tsx` 的挂载，同时清掉 `styles/global.css` 的 `.pinbar*` 规则；`main.body` 顶部只留面包屑。
- **置顶 = 目录栏条目行尾的图钉**：`appSidebar` 每个条目行的动作组（悬停显形的 `＋ / ⋯`）前面加一颗 `pin` 图钉按钮，点一下置顶、再点取消（`stopPropagation`，不跳转当前条目）；已置顶那一条的图钉**常显**并走主题色（`.sb-add.on`），目录里一眼能看出当前默认条目。右键菜单与条目「更多」菜单的文案同步成「置顶（设为默认条目）/ 取消置顶（清除默认条目）」，条目菜单图标换成 `pin`。
- 底层口径不变：置顶仍写 `settings.defaultEntry`（`PATCH /api/settings`），`nx-sk status` 与省略 `<ref>` 的 CLI 命令照旧使用它，设置页的默认条目下拉 / `entryScopeLimit` 不动。
- `asset/icon` 新增 `pin` 图标（正放图钉：帽 + 钉身 + 针）并登记进「功能 → 图标」表。

### Tests

- 新增 `tests/web-pin.mjs`（纳入 `pnpm run test:web`）：真机 Chrome 断言正文视图无 `.pinbar`、目录栏每个条目都有置顶图钉（14px 渲染）、行尾图钉能置顶 / 取消并写回 `defaultEntry`、点图钉不跳走当前条目、刷新后置顶保持、右键菜单仍可置顶，零浏览器报错。

## [Unreleased] - 2026-12-24 命令面板人工标记图标改 16px（与 viewBox 1:1）渲染（任务 #163）

### Fixed

- **命令面板的人工标记图标不再发虚**（用户附图原话「这里的svg不够清晰」）：✓ / ✗ / 编辑 / 删除原先走 `sm` 档（12px），16 格 viewBox 的线稿被缩到 0.75×，1.2–1.7 的描边掉到约 1px 以下、被抗锯齿糊成浅灰。现在这排标记按钮改用 `lg`（16px，与 viewBox 1:1）渲染，按钮同步放大到 28px，与「领取并执行」主按钮同高（`CommandPanel.tsx` 的 `.cmd-mark-btn` + `styles.css` 的 `.cmd-panel-marks` 规则）。
- `asset/icon` 的纪律注释补第 4 条「清晰度」：16 格线稿只有 lg 是 1:1；sm / md 分别是 0.75× / 0.875×，小按钮里要当主辨识的图标用 lg，别用 sm。

### Tests

- `tests/web-source-command.mjs`：断言命令面板的人工标记按钮里 SVG 实际渲染尺寸为 16×16（lg 档），防止再退回 12px。

## [Unreleased] - 2026-12-24 md 实时编辑器的 GFM 表格渲染修复（任务 #162）

### Fixed

- **md 实时编辑器里的表格不再显示成原始竖线文本**（用户截图）：CodeMirror 解析出的 `Table` 之前只被加上等宽行样式，`| --- |` 分隔行和竖线原样留在页面上。现在光标不在表内（或编辑器未聚焦）时整块替换成真正的 `<table>`（`components/fields/md/table.ts`）：表头底色、列对齐（`:---:` / `---:`）、行内代码/粗体/斜体/删除线/链接/内联图按排版显示，分隔行与竖线隐藏，沿用 `.md-body` 预览样式（卡片 11.5px / 文档 14px）。
- **表格编辑**：点任意单元格 → 整张表露出 markdown 源码并把该格源码区间选中（`cm-md-table-src` 等宽样式），直接打字即可替换该格或增删行；光标移出表格后重新收成渲染后的表格。`Ctrl`/`⌘`+点击单元格里的链接仍按原语义在新标签页打开。
- 非顶层表格（引用 / 列表内）保持源码样式；同时修复 `TableCell` 提前 `return false` 导致嵌套表格内行内格式不生效的问题。

### Tests

- 新增 `tests/web-md-table.mjs`（纳入 `pnpm run test:web`）：真机 Chrome 断言渲染出真 `<table>`、表头/表体/对齐/边框/行内代码粗体删除线链接、分隔行与竖线不可见；点格露出源码且选中该格、打字替换后移出恢复并保存落库；文档模式仍渲染表格；零浏览器报错。

## [Unreleased] - 2026-12-23 visualize 卡片补齐 MiniMax GenUI 的完整图表子系统（任务 #160）

### Added

- **`<viz-chart>` 图表组件一比一移植**（`src/web/frontend/components/fields/visualize/chart/`，9 个文件）：把 MiniMax GenUI 运行时里的图表子系统整份搬过来——配置契约（model）、调色板（colors）、数值格式化（format）、统计（stats）、Chart.js 家族（chartjs / chartjs-extra）、自绘家族（dom）、五个插件（references / valueLabels / errorBars / boxPlot / centerText）、自定义元素本体（element）、注入装配（install）。
  - **21 种图型**：`line` `area` `stackedArea` `bar` `horizontalBar` `stackedBar` `horizontalStackedBar` `stackedBar100` `horizontalStackedBar100` `sparkline` `scatter` `pie` `histogram` `waterfall` `heatmap` `leaderboard` `rankedList` `funnel` `boxPlot` `sankey`。
  - **逐系列配色**：`spec.colors = {"营收":"var(--chart-2)"}`；未指定时按 `--chart-1…6` 顺序取色，饼/环类逐点着色。
  - **主题跟随**：宿主把 nx-sk 的 `--ink/--paper` 调色板翻译成卡片契约的 `--foreground/--card/--accent`，主题/语言变化时重算配色并重绘（`refreshCharts`）。
  - 参考线 / 参考带 / 标注点 / 数值标签 / 误差区间 / 箱线叠层 / 圆环中心文字都按原实现保留。
- **Chart.js 改为宿主内联注入**（`chart.js@4.4.9`，MIT）：卡片用到图表时按需动态加载 UMD 源码并内联进沙箱，**离线也能画**，不进首屏包；卡片自己不必引外部脚本。
- 场景提示词（`src/shared/fields/visualize/scenario.ts`）补齐图表契约：图型清单、逐系列配色、可选字段、对比多图写法。
- 用户向文档 `assets/nx-sk/references/B17-可视化卡片.md` 补图表一节（配置形状 + 21 种图型 + 各形状的关键字段）。

### Fixed

- **visualize 场景提示词的写入口径写错了**：`--data` 收的是「字段 → 值」的映射，原文却写成「把 `{v,schema,title,summary,html}` 存成文件直接 `--data`」——照着做会把 `v` 当成字段名新建出一个垃圾字段。场景提示词与 `assets/nx-sk/references/B17-可视化卡片.md` 已改成 `{"<字段key或字段名称>": {v, schema, title, summary, html}}`。
- **卡片片段不再被 2000 字符截断**（`shared/fields/visualize/index.ts`）：`parseVisualize` 里的 html 之前走了标题用的 `str()`（上限 2000），保存后片段被切断 → 卡片脚本语法错误、图表与交互全废。片段改用自己的上限（400 KB），并补了回归单测。
- 图表子系统里的类改用 `declare` + 构造函数赋值：类字段在低 target 下会被 esbuild 降级成 `__publicField` 辅助调用，而这段源码要原样注入 iframe（辅助是模块作用域的，注入后会 ReferenceError）。

### Tests

- `tests/web-visualize.mjs` 增加图表断言：Chart.js 家族出 canvas、数据集名与逐系列配色按 `--chart-2` 生效、自绘家族出行数。
- `tests/unit/visualize-field.test.mjs` 增加「片段长度不被标题上限截断」回归。

## [Unreleased] - 2026-12-23 新增 visualize 字段：可视化卡片（HTML 沙箱）（任务 #160）

### Added

- **新字段类型 `visualize`（可视化卡片）**：值 = `{v, schema:"nx-sk/visualize@1", title, summary, html, state}`；`html` 是一段卡片片段（`<style>` + 标记 + `<script>`），在 Peek 子页的**沙箱 iframe** 里运行，主页只留一张摘要卡（标题 + 片段字符数 + 「含脚本」标记）。
  - **沙箱与 MiniMax GenUI 同口径**：iframe 带 `sandbox="allow-scripts"`（不给 `allow-same-origin` → opaque origin，卡片读不到宿主页面）；CSP 与导出产物一致（`default-src 'none'`、`connect-src 'none'`、只放行 cdnjs/jsdelivr/unpkg/esm.sh/fonts 与 `data:`/`blob:` 图片）。
  - **宿主与卡片走 MessagePort + JSON-RPC 2.0**（方法名沿用 `ui/initialize`、`ui/notifications/size-changed`、`minimax/gen-ui/ready`、`minimax/gen-ui/capture-snapshot`、`minimax/gen-ui/export-svg`）：卡片上报尺寸与就绪状态；宿主把 nx-sk 的 `--ink/--paper` 调色板**翻译**成卡片契约的 `--foreground/--card/--accent`（卡片因此在 MiniMax 与 nx-sk 两边都成立）；卡片可调 `minimax.setWidgetState()`（状态存回字段值）、`minimax.sendFollowUpMessage()`、`minimax.openExternal()`、`minimax.copyText()`。
  - 卡片侧运行时是**自包含函数 + toString**（`components/fields/visualize/runtime.ts`）：既保留类型检查，又能原样注入 iframe；片段挂载用 `<template>` + 脚本替换（DOM API 插入的 script 不会执行，必须换成新元素才跑）。
  - Peek 底部提供「复制片段 / 导出 SVG / 复制 JSON」；卡片里的 `<viz-chart>` 由运行时按需挂 Chart.js。
- **场景提示词封装**（`src/shared/fields/visualize/scenario.ts`）：写明卡片三段式写法、可用 CSS 变量与预置类、沙箱能/不能做什么、以及**与 `artifact` 的分工**（固定形状走 artifact，形状自由或要交互才写卡片）。
- 用户向文档 `assets/nx-sk/references/B17-可视化卡片.md`；`docs/field-notion-ux.md` §22、`docs/field-architecture.md` Peek 表、`docs/behavior-parity.md` 同步。

### Tests

- `tests/unit/visualize-field.test.mjs`：值解析脏输入收口、coerce 空卡片不落盘、沙箱文档带 CSP 且片段里的 `</script>` 被转义、场景提示词含沙箱纪律与 artifact 分工。
- `tests/web-visualize.mjs`（纳入 `pnpm run test:web`）：真机 Chrome 断言 iframe 的 `sandbox` 属性、卡片脚本真的执行（滑块改数值）、**卡片读不到宿主页面**、尺寸回传撑开 iframe、片段落盘、刷新后重开、删除归档，零控制台 error。
- `tests/unit/peek-route.test.mjs` 的 Peek 类型清单补 `visualize`（8 类）；`tests/unit/mindmap.test.mjs` 的「追加在尾部」断言改成「mindmap 之后只允许追加」（尾部位让给 visualize）。

## [Unreleased] - 2026-12-23 md 字段正页改成单面实时编辑（任务 #159）

### Changed

- **md 字段不再拆「编辑框 + 预览框」两块**（用户原话「我需要实时编辑功能 而不是一个编辑一个预览面板 太分散了 不好看」）：正页现在是一个**单面实时编辑器**（`components/fields/md/live.tsx`），底层是 CodeMirror 6（`@codemirror/*`，MIT），值仍是纯 markdown 字符串（正文即真相，CLI / 导出 / 备份读写不变）。旧形态的「有内容默认阅读态、点编辑展开 textarea + 下方预览」整条退役。
  - **边写边排版**：标题按级放大、粗体/斜体/删除线/行内代码/链接直接按效果显示；引用带左侧竖线、代码块用等宽底、表格行等宽、待办 `[ ]` 渲染成可点复选框（点一下写回正文 `[x]`）；光标所在行露出 `##` / `**` / `[ ]` 等语法标记，离开该行收起标记按排版显示（未聚焦时一律不露源码）。
  - **图片内联**：`![说明](f_xxx)` 不在当前行时解析附件库渲染成缩略图（点开放大），缺失显示「[图片缺失: id]」；下方图库只在正文引用了图时出现。
  - **插入链保持**：Ctrl+V 贴图 / 拖入 / 工具栏图片按钮 / 「从附件库插入…」仍然上传附件库并插到光标处（抽了纯函数 `insertSnippetAt`，替换选区、前后按需补空格、光标落点有单测）。
  - **保留的快捷键语义**：`Ctrl`/`⌘` + 点击链接或裸域名打开、点裸 IP 复制（抽了 `smartTokenAt` 精确定位点击处 token）；工具栏统计随计数文案改为「IP N 个（Ctrl+点击复制）」。
  - 文档模式（doc）：同一编辑面，工具条与图库隐藏，字号放大到阅读级；卡片模式保留附件库插入入口与工具条。
- 新增依赖（均为 MIT，随条目页 / 组件按需打包）：`@codemirror/state`、`@codemirror/view`、`@codemirror/commands`、`@codemirror/language`、`@codemirror/lang-markdown`（其内部依赖 `@lezer/markdown` / `@lezer/highlight` 随包安装，不直接 import）。
- 文档同步：`docs/field-notion-ux.md` §14、`docs/doc-mode.md` §四、`docs/behavior-parity.md` md 行、`docs/field-architecture.md`、`assets/nx-sk/references/B03-图文.md` §五。

### Tests

- `tests/unit/md-source.test.mjs` / `tests/unit/md-smart.test.mjs`：`insertSnippetAt`（插入位置、替换选区、越界夹回、不重复补空格）与 `smartTokenAt`（点中才命中、普通文字不误报）。
- `tests/web-md-live.mjs`（纳入 `pnpm run test:web`）：真机 Chrome 断言只有一个编辑面、无旧 textarea / `.md-preview`、标题放大且非当前行隐藏 `##`、粗体与行内代码有实时样式、待办复选框写回 `- [x]`、图片内联解析到附件地址、附件库 / 文件选择 / Ctrl+V 粘贴三条插图链都落到光标、保存后改动都落库、文档模式图标/字号/隐藏工具条与图库、零控制台 error。

## [Unreleased] - 2026-12-23 dbdesign 导入改成追加，不再覆盖当前画布（任务 #158）

### Fixed

- **dbdesign 画布不再有覆盖入口**（用户原话「你这个导入居然还会覆盖?? 别要覆盖功能」）：工具栏去掉「载入 RBAC 示例（替换当前画布）」；空态「载入 RBAC 示例」保留但只在空画布生效（`loadDemo` 加 `empty` 硬判断），非空画布上没有任何一键覆盖的入口。
- **「从 SQL 生成」改为「追加到画布」**：新增共享纯函数 `shared/fields/dbdesign/merge.ts` 的 `appendDbDesign(base, incoming)`——旧表 / 列 / 评论一条不删；新表 id 重新编号避开现有 id，表名撞名加 `_2` / `_3` 后缀；新表内部的 `ref` 与评论的 `tableId / columnId` 跟着重映射，指向外部的外键摘掉；新表坐标整体平移到现有内容右侧。预览区明示「追加到现有画布（不覆盖）」。
- 被覆盖的字段数据已用 `nx-sk entry field-restore --rev 45` 恢复到覆盖前的 14 表版本（rev 48，restore 本身也留在历史里可再回退）。
- 文档同步：`assets/nx-sk/references/B14-数据库设计.md`、`docs/behavior-parity.md`。

### Tests

- `tests/unit/dbdesign.test.mjs`：`appendDbDesign` 断言 5 + 2 表、撞名后缀、id / 外键重映射、坐标右移、评论 / 标题 / 方言不被改、纯函数不改入参、空画布直接采用来稿。
- `tests/web-dbdesign.mjs`：工具栏 2 个按钮且非空画布无「载入 RBAC 示例」；SQL 导入后 7 表 / 6 外键且 `users` 仍在；原「替换当前画布 → 载入示例恢复 5 表」改为「追加不覆盖」断言。

## [Unreleased] - 2026-12-23 mind-elixir 改回普通静态 import 并补引样式（任务 #157）

### Fixed

- **`mind-elixir` 不再用动态 `import()`，改成普通静态 import**（用户原话「动态import? 为什么不直接安装npm包?」）：它本来就是 `package.json` 的 `dependencies` 里的一条普通依赖，动态加载只影响加载时机、没有额外收益；面板本来按路由懒加载条目页（`route/registry.ts`），静态 import 后它只进条目页那一段 chunk，首屏基础包不变。
- **补上漏引的 `mind-elixir/style.css`**（包 README 要求）：之前画布只有 DOM、没有布局规则，节点会退化成无样式堆叠；现在与 `dbdesign` 引入 `@xyflow/react/dist/style.css` 同口径，在 `canvas.tsx` 顶部显式引入。`tests/web-mindmap.mjs` 新增计算样式断言（`.me-nodes` 为 flex、根节点有非零尺寸），钉住「样式真的加载了」。
- 文档同步：`docs/mindmap-references.md`、`docs/behavior-parity.md`、`assets/nx-sk/references/B16-思维导图.md`，以及本文件 #154 条目里「动态加载」的表述，统一改为「普通依赖 + 随路由懒加载」。

## [Unreleased] - 2026-12-23 「添加字段」的类型 / 分组改成带 filter 的图标列表（任务 #156）

### Changed

- **「添加扩展字段」弹窗不再用原生 `<select>` 选类型**（用户附图原话「没filter」）：20 多种类型挤在一条系统下拉里，既不能筛也看不出类型之间长什么样。现在类型是一张**带 filter 的列表**——顶部一个筛选框（中文名与英文 id 都能搜，如 `table` / `entrylist`），中间一列**每行带 SVG 字形**的类型，最后一行是「添加「<名称>」」这个动作；当前类型既标在标题上也在行内打勾。分组用的是同一个列表组件（组数 ≥ 6 才出 filter，组少时 filter 只是噪音），「正文（不归组）」是列表第一项。
- **共用一个新组件 `components/filterPicker`**：顶部 filter / 中间列表 / 末行动作；键盘 ↑↓ 在筛选结果里移动、Enter 选中、Esc 清空搜索；中文输入法组字期间的 Enter 与方向键交还输入法。列表与动作按钮各有独立无障碍名，动作**不进** `listbox`（否则读屏会把它念成一个可选项）。
- **文档模式的「转换类型」找回 filter**：「+ 加块」与空块「转换」原先各有一套状态，只有前者带 filter；现在合成同一个弹层（`typeMenuPopup`），斜杠指令也走它。
- 视觉按既有口径收口：无渐变、不铺色块、容器不投影，只靠 1px 线条；筛选行聚焦与动作行悬浮用主题色浅阴影。列表高度取 `--row-h` 的整数倍，不会把一行切成两半；弹窗加宽到 520px（窄屏 92vw），名称 / 初值补 `aria-label`，常驻小字说明收进 `InfoDot`。

### Added

- `src/web/frontend/asset/icon/fieldType/index.tsx`：字段类型的 SVG 字形表（`Record<FieldType, …>`，加类型不补图标即 tsc 报错），与动作图标同在 `asset/icon/` 下、各自一张登记表。
- `tests/web-field-picker.mjs`：真机 Chrome 断言类型是带 filter 的列表（不是 select）、行内都有 SVG 字形、末行是「添加」动作、中文与英文 id 都可筛、↑↓+Enter 可选、分组 filter 与落库（字段挂进所选容器）、转换菜单同样可筛。纳入 `pnpm run test:web`。

## [Unreleased] - 2026-12-23 新增思维导图字段（任务 #154）

### Added

- **新字段类型 `mindmap`（思维导图）**：主页面只露入口卡（标题 +「N 个节点 · M 层」），画布全在 Peek 子页（默认整页，接 `#/entries?entry=<id>&peek=<字段key>` 深链）。底层直接引入 MIT 许可的 `mind-elixir@6.0.4`（普通依赖、随条目页按路由懒加载，卸载即 `destroy()`），支持节点增删改、拖拽、撤销/重做、缩放适应、示例导图，以及 Markdown 大纲导入 / 导出。
- **新模块 `mindmap`（CLI 与 HTTP 同源）**：`mindmap get` 读节点树与规模、`mindmap set` 整份写回、`mindmap import --markdown` 从 `# 标题 + - 缩进列表` 导入、`mindmap export` 还原 Markdown 大纲；Markdown 互转是 `shared/fields/mindmap` 的纯函数，面板与 CLI 共用。类型推断认 `nx-sk/mindmap@1` / `{nodeData:{topic}}`，业务场景复制含完整操作 SOP。
- **开源调研**：`docs/mindmap-references.md` 记录 B站 / 知乎 / 小红书 / GitHub 的 AI 思维导图项目与许可选型；与 `docs/dbdesign-references.md` 同口径，只引 MIT 库、不复制 AGPL 源码。
- 手册同步：`assets/nx-sk/references/B16-思维导图.md`、`docs/field-notion-ux.md`、`docs/field-architecture.md`、`docs/behavior-parity.md`、`B15`、`SKILL.md`、`README.md`。

### Tests

- `tests/unit/mindmap.test.mjs` / `tests/unit/mindmap-cli.test.mjs` / `tests/smoke.mjs` / `tests/web-mindmap.mjs`：解析与 Markdown 往返、CLI+HTTP 同源、真机 Chrome 的 Peek 画布与 Markdown 导入导出。

## [Unreleased] - 2026-12-22 条目底部「已标不填」提示不为内置原始资料袋占整块区域（任务 #152）

### Fixed

- **内置「原始资料」袋不再单起底部提示块**：`fill: optional` 的 source 字段是暂存区，不是用户决定
  回避的字段。条目页底部 `.entry-hints` 原先因它单独渲染一行「另有 1 项已标不填、不计入完整度：
  原始资料」，在正文下方白占一整块区域；现在按字段类型过滤掉 `source` 字段，只有真有普通未填
  字段或其他「已标不填」字段时才显示提示（still 不影响 `missing` 提示与 CLI 输出）。
- 文档同步：`docs/ide-shell.md` 补明内置原始资料袋不计入底部提示。

### Tests

- `tests/web-source-hints.mjs`：真机断言只有原始资料袋时无 `.entry-hints`、加普通未填字段后
  `missing` 提示照常显示且不含「已标不填」；纳入 `pnpm run test:web`。

## [Unreleased] - 2026-12-22 移除「插入容器」预设入口（四象限 / 纵向小节）（任务 #153）

### Removed

- **卡片正文顶部的「插入容器」菜单整条退役**：它下面的「插入四象限（2×2）」「插入纵向小节」两个
  预设按钮已删除——容器不作为「从按钮插一个空壳」的起点，并排/嵌套一律靠拖拽产生（拖到块左/右缘
  由服务端包 `row`，拖进容器接尾）。
  - `BlockBoard` 的 `onAddPreset` 属性、`EntryDetailColumn` 的同名入参、`entries/index.tsx` 的
    `addPreset` 动作（含逐个 POST 建树、toast）全部删除；`.board-bar` 只在服务端没下发结构树时
    作为告警条保留（`notice`），`.board-bar .right` 的悬浮样式随之清理。
  - 服务端与 CLI 能力不变：`entry block-add --kind container`、`block-move --side`、
    「点虚线新建分组 + 弹窗勾选字段」都照旧。
- 文档同步：`docs/block-tree.md` 删除「四象限」小节与实现现状里的预设字样；`docs/doc-mode.md` 的
  `.board-bar` 一行改为「仅服务端告警时出现」。

### Tests

- `tests/web-tree.mjs`：删除四象限预设步骤；「移出到根」的落点不再依赖 `.board-bar`，改为在正文里
  扫出 `into:root` 落点后再拖；新增「卡片正文没有『插入容器』按钮」断言。
- `tests/web-doc.mjs`：切回卡片后改断言 `.board:not(.board-doc)` 存在且「插入容器」按钮不存在。

## [Unreleased] - 2026-12-22 条目头空白顶栏收口：「更多」收进工具栏，保存条只在脏时出现（任务 #151）

### Changed

- **条目卡片顶部不再常驻一条只有 ⋮ 的空白顶栏**：`.colhead.sticky-head` 原先无论有没有改动都渲染，
  干净状态下整行只剩最右边的「更多」按钮，在工具栏和条目名之间形成一大条空白区域。
  - 「更多」按钮移到页面工具栏右上角（与右栏大纲切换 / 打码按钮并列），与右栏共用同一份
    `entryMenu.ts` 动作清单（复制定位 / 默认条目 / 变化历史 / 切换视图 / 恢复已移除字段 / 复制 / 删除）；
  - 条目卡片里的 `sticky-head` 只在有未保存改动时渲染为 `.entry-dirty-bar`（`N 处改动未保存` +
    `保存` + `放弃改动`），继续吸顶，长条目滚到一半也能保存；干净时整条不占位。
- 文档同步：`docs/ide-shell.md`、`docs/doc-mode.md` 的「条目头更多」改指页面工具栏条目「更多」。

### Tests

- `tests/web-entry-head.mjs`：真机断言干净时无空白顶栏且工具栏与标题间距 ≤ 8px、工具栏「更多」菜单动作齐全、
  脏时才出现 sticky 保存条且「放弃改动 / 保存」后收起；文档模式同样无空白顶栏并能经工具栏菜单切回卡片；
  纳入 `pnpm run test:web`。`tests/web-ide-shell.mjs` 的 #122 断言改查整张条目卡片（不再依赖 `.colhead`）。

## [Unreleased] - 2026-12-22 条目头收口：标题高度归位 + 已移除字段不再常驻（任务 #150）

### Fixed

- **条目名标题高度归位**：全局 `textarea` 的 `min-height: 56px` / `resize: vertical` 把条目头标题撑成
  一大块带把手的框。`.entry-title-input` 收成 `min-height: 0` + 32px 单行高度（多行由 `AutoTextarea`
  按内容撑开，补回 `box-sizing: border-box` 下的 2px 边框，宽变化时用 `ResizeObserver` 重排），
  hover 时不再被 `textarea:hover` 抢回边框；doc 视图标题同样不再被 56px 下限撑高。
- **「已从本条目移除」管理条不再常驻主页面**：已移除字段不再一直挂在标题下面；恢复入口收进
  条目「更多」菜单的 `恢复已移除字段（N）`（仅在有脱离字段时出现），点开弹窗逐个「恢复」，
  恢复最后一个后弹窗自动收起，值原样回来。后端冲突提示同步改指新入口。

### Tests

- `tests/web-detached-fields.mjs`：真机断言标题高度 / 无 resize 把手、主页面无移除条、
  「更多」菜单弹窗恢复字段值并自动收起；纳入 `pnpm run test:web`。

## [Unreleased] - 2026-12-22 source 业务场景提示词：回写状态与产出 + 优先转换成袋外字段（任务 #149）

### Changed

- **source 字段「业务场景复制」提示词**（`src/shared/fields/source/scenario.ts`）：
  - 领取执行后必须**立刻回写状态与产出**：`nx-sk task mark <条目id> <资料id> --status done
    --result "产出：…"`（失败 `failed` + 原因），明确「不要把任务一直留在待领取」，并加收尾自检
    `task list --entry <id> --json` 应无待领取。
  - **优先转换成袋外字段**：读 `entry fields <id> --json`、缺字段就 `entry add-field`；文字 / 图片 →
    `md` / `text`、文件 → `file`（写已有 fileId，不用重新 `file add`）、网址 → `reference`；
    写值走 `entry update --set --dry-run`（多行用 `--data @body.json`），整理完
    `source update --id <资料id> --mapped <字段key>` 留痕、原件保留不删。
  - 袋摘要补构成与进度：文字 / 文件 / 网址条数、文字内嵌图张数、**未整理到字段 N 条**；
    有文件 / 文字 / 图片时追加「整理优先」一行（带具体条数），空袋 / 只有网址时不硬凑；脏值不抛。
- 文档同步：`A01-领取source命令`（规矩补 4/5 条、第五节的资料→字段对照表、常见错）、
  `A02-定位条目`（source 业务场景段）、`B05-原始资料`（整理优先 + 领取后回写）。
- 测试：`tests/unit/field-scenario.test.mjs` 补回写 / 转字段 / 构成断言 + 新用例（文件 / 内嵌图 / 纯网址 / 空袋）；
  `tests/web-field-scenario.mjs` 预置一条带图文字并断言真机业务场景复制文本含新口径。

## [Unreleased] - 2026-12-22 字段 Peek 子页深链路由 + dbdesign 右侧不再被截断（任务 #148）

### Added

- **字段 Peek 子页的 URL 深链路由**：所有有 Peek 子页的字段（`source` / `shortcut` / `grill` /
  `artifact` / `quick` / `dbdesign`）打开时把 `#/entries?entry=<id>&peek=<字段 key>` 写进地址栏，
  关闭时清掉；刷新、新标签页或书签直接打开该 URL 会自动重开对应字段的 Peek 子页，不再「刷新就丢」。
  - 字段抽象层登记：`FIELD_CAPS` 新增 `peek: boolean`（6 类 Peek 字段为 true），控件统一用
    `components/peek/route.ts` 的 `useFieldPeek(def.key, ctx)` 接入；`util/entryRef.ts` 提供纯函数
    `parseEntryRoute` / `peekHash` / `syncPeekHash`。
  - `App` 的旧地址归一保留 `peek` 参数；条目页校验陈旧 / 非法 `peek`（字段已删或类型没有 Peek 子页）
    并清掉；Peek 头部「新标签页」链接改为指向同一字段的 Peek 深链；空内容的 `artifact` / `dbdesign`
    直接深链打开时也能进入 Peek 子页（dbdesign 自动给一张空白表）。
  - 文档：`docs/field-architecture.md` §2.1 补全 6 类 Peek 字段与深链约定。

### Fixed

- **dbdesign Peek 右侧被截断**：`.dbd-work` / `.dbd-peek .peek-body` 补 `min-width: 0` 与横向裁切；
  右侧检查器改为可收缩（`flex: 0 1 300px; min-width: 0; max-width: 100%`），窄分栏 / 缩放后不再被
  挤出视口右侧；评论卡片与长文本 `overflow-wrap: anywhere` 不撑宽检查器；`Peek` 头部右侧控件
  不参与收缩，长标题只压左侧并省略号截断，保证「关闭 / 打开方式」始终在视口内。
- 测试：新增 `tests/unit/peek-route.test.mjs`（深链拼装/解析/清参 + `FIELD_CAPS.peek` 登记）与
  `tests/web-peek-route.mjs`（6 类字段点击写 URL → 刷新直达 → 关闭清参 → 非法参数清理 →
  新标签页链接 → dbdesign 右缘不溢出），并纳入 `pnpm run test:web`。

## [Unreleased] - 2026-12-22 dbdesign 画布与评论列表 UI 收口：去重复控件 · 评论不裁切 · 列表可拖拽（任务 #147）

### Fixed

- **去掉画布左下角重复的 React Flow 自带控件**：`@xyflow/react` 自带的 `Controls`（+ / − / 适应）
  与右下角 `.dbd-zoom` 同时出现——`display: none` 被 xyflow 样式覆盖。改为不渲染 `<Controls>`，
  缩放只保留右下角一套线条风控件。
- **评论列表不再被截断**：去掉 `.dbd-note-list` 的 `max-height: 220px; overflow: auto` 内层滚动，
  长列表不再把卡片裁成半截或把「添加评论」推出可视区；整列跟随检查器一起滚动、高度自适应。
- AI 评论卡片去掉左侧 2px 主题色竖条（一个页面最多一个色块；虚线边框已区分两类评论）。

### Changed

- **画布工具栏按钮图标化**：`新建表 / 自动布局 / 载入 RBAC 示例` 改为 SVG 图标按钮
  （`+` / 新登记的 `layout` / `book`），无障碍名与悬浮说明保留，悬浮给主题色浅阴影。
- **评论列表补齐拖拽手柄与换序**：每张评论卡片带 `grip` 手柄、可拖拽；`ops.ts` 新增纯函数
  `reorderNotes(doc, kind, from, to)`，只在 `notes`（用户）或 `aiNotes`（AI）各自数组内换序，
  两类不混排；全局「全部评论」不再按时间重排，显示顺序与存储顺序一致（用户在前、AI 在后）。
- 测试：单测覆盖 `reorderNotes`；`tests/web-dbdesign.mjs` 断言无 `.react-flow__controls`、
  工具栏为纯图标按钮、评论列表无 `max-height`/内层滚动且不被裁切、评论卡片带手柄且可拖拽。

## [Unreleased] - 2026-12-22 Ctrl/⌘+S 拦截浏览器保存网页，改走内置保存（任务 #146）

### Added

- **全局 Ctrl/⌘+S 快捷键**：`App` 在 window 上统一 `preventDefault` 拦掉浏览器默认的
  「保存网页（为 HTML）」，再广播 `SAVE_EVENT`（`nx-sk:save`）；条目页与设置页把各自已有的
  保存链接上这个事件（与顶栏「保存」按钮同一条链：条目草稿落盘、设置 PATCH），其它页面只拦不弹窗。
  监听挂在冒泡阶段：快捷键字段的录入弹层在捕获阶段 `stopPropagation`，录 `Ctrl+S` 不会被抢走。
- 测试：`tests/web-save-shortcut.mjs` 真机断言条目页 / 设置页 Ctrl+S 的 PATCH 落盘、未保存提示消失、
  keydown `defaultPrevented` 为真，并纳入 `pnpm run test:web`。

## [Unreleased] - 2026-12-22 dbdesign 注释完整可见：自适应高度多行框（任务 #145）

### Fixed

- **dbdesign 检查器的表注释 / 列注释不再被单行输入框遮蔽**：长注释在 300px 检查器里只剩一行可见，
  其余内容被横向截掉。改用与 textarea / 图文字段同源的 `AutoTextarea`（`minRows=1`，随内容自动换行撑高），
  长注释完整显示、所见即所得。
- `AutoTextarea` 修正 `box-sizing: border-box` 下 `height = scrollHeight` 不含上下边框、导致最后一行
  被裁 2px 的问题；并用 `ResizeObserver` 在宽度变化（切 Peek 形态 / 拖分栏 / 窗口缩放）时重新量高。
- 测试：`tests/web-dbdesign.mjs` 增补长表注释 / 列注释断言（是多行 textarea 且 scrollHeight ≤ clientHeight、
  scrollWidth ≤ clientWidth）。

## [Unreleased] - 2026-12-22 dbdesign Peek：UI 规范收口 · 检查器分两层（任务 #144）

### Changed

- **dbdesign 的 Peek 检查器分两层**：高频操作（画布 / 表 / 列 / 评论）留在主视图；
  设计名、导出方言、表列表、复合唯一、「从 SQL 生成」、「导出建表语句」与回收箱收进第二层
  「检查器设置」视图（Esc 先退出设置层、再关 Peek，按栈深区分高低频）。
- **UI 口径统一**：去掉渐变 / 色块 / 静态投影；区域只用 1px 边框线条体现，按钮为边框线条风
  （内部与外部同色）、只在悬浮时给主题色浅阴影；卡片无立体投影，首页黑白灰。
- **列表规范**：列列表、表列表、评论列表都带 filter、拖拽手柄与末行「添加这个元素」；
  `ops.ts` 新增纯函数 `reorderTables` / `reorderColumns`（换序只改数组顺序，不动 id / 外键 / 评论）。
- **图标化操作 + 可撤回删除**：表 / 列 / 复合唯一 / 评论的删除与复制等操作改为 `asset/icon`
  图标按钮（无障碍名沿用原文字）；删除不弹确认框，进会话内回收箱并给带「撤回」的 toast
  （撤回按整份 doc 快照整体还原，避免连带外键 / 评论丢失）。
- 画布表头加拖拽手柄；去掉头部小字提示与多余说明文字。
- 测试：单测覆盖 `reorderTables` / `reorderColumns`；`tests/web-dbdesign.mjs` 增补 UI 规则断言
  （无渐变、静态无投影、悬浮主题色阴影、列表 filter 与末行添加、删除可撤回、设置层 Esc 返回）。

## [Unreleased] - 2026-12-22 dbdesign：用户评论与 AI 评论分字段 + 分样式（任务 #143）

### Changed

- **dbdesign 评论拆成两个 JSON 字段**（用户原话：「dbdesign 使用 ai 生成的评论和用户的评论 采用不同的
  json 字段，ui 显示也需要不同」）：
  - `notes` 只放**用户评论**（「要求」，优先级最高）；新增 `aiNotes` 放 **AI 生成的评论**（改完留痕 /
    说明），形状与 `notes` 相同、解析与上限一致，但不混放。老值没有 `aiNotes` 时解析为空数组，无需迁移。
  - CLI：`dbdesign note` 默认写 `notes`；`--ai` 写 `aiNotes`（id 前缀 `a…` 与用户评论的 `n…` 分开）。
    `dbdesign get` 同时返回 `notes` / `aiNotes`，`--note <id>` 两边都能命中并多给 `noteKind`；
    `dbdesign set --keep-notes` 两类评论各自合并去重；`dbdesign note --dry-run` / 返回带 `kind`。
  - 业务场景 SOP：AI 留痕改用 `dbdesign note --ai`（写进 `aiNotes`，不得混进用户 `notes`）；
    优先级说明同时点明 AI 评论（aiNotes）与表 / 列备注（comment）都不是用户要求。
  - 面板 UI：用户评论卡片带「我」标、保持「复制给 AI」；AI 评论卡片单独成组、虚线卡片 + 左侧色条 +
    「AI」标，不提供「复制给 AI」。画布上表 / 列徽标也分开（用户评论用实心强调色，AI 评论用
    虚线「AI」徽标）；「全部评论」按时间合并两类并按样式区分。RBAC 示例加了一条 AI 评论展示效果。
  - 文档（B14 / A02 / field-notion-ux）与单测 / 真机回归同步更新。

## [Unreleased] - 2026-12-21 业务场景复制：字段类型的 SOP + 评论优先级（任务 #141）

### Added

- **「业务场景复制」通用动作**（块头「⋯」，紧挨着「定位复制」）：在定位骨架（定位符 + 读条目 +
  读字段命令）之上，按字段类型追加「这个字段怎么干活」。模板方法在 `src/shared/fieldScenario.ts`
  （骨架固定），字段类型在 `src/shared/fields/<type>/scenario.ts` 自己实现「定位字符串 + 内部处理信息」：
  - **source**：把资料袋的简单操作 SOP 放进提示词——`task list --entry <id> --json` →
    `setting set --set defaultEntry=<id>` → 执行命令原文（先 `--dry-run`，白名单 entry add / entry add-field /
    entry update）→ `task mark <id> <资料id> --status done --result "…"` → `source update --mapped`；
    纪律：原文不改、袋是明文（敏感值进密文字段）；附带当前袋摘要（条数 / 待领取）。
  - **dbdesign**：提示词里强调**用户评论优先级最高**——用户评论（notes）是「要求」，与 AI 生成的
    表 / 列备注（comment）不是同一回事，用户评论要求更高级；SOP：`dbdesign get --json` 读全量 →
    `dbdesign set --keep-notes` 整份写回 → `dbdesign note` 留痕 → `dbdesign export`。
  - 其余没有专属实现的类型：给通用写回口径（`entry update <id> --set "<key>=<新值>" --dry-run`）。
- **Peek 边框（头部）统一支持复制按钮**：字段的 Peek 子页把字段上下文交给 `Peek` 的 `fieldCopy`，
  边框画「定位复制 / 业务场景复制」两颗按钮——source / dbdesign 之外，grill / quick / shortcut /
  artifact 的 Peek 头部现在也有（不用先关面板）。
- 动作命名对齐：原「复制字段定位」改称 **定位复制**，新动作叫 **业务场景复制**；
  设置项「复制字段时附带值」（`fieldCopyIncludeJson`，默认关）同时作用于两种复制；
  密文字段不给业务场景（不引用专用读口、不附带原文）。

### Tests

- `tests/unit/field-scenario.test.mjs`：每种类型的业务场景文本、source SOP / 袋摘要、dbdesign
  评论优先级、通用写回口径、密文边界、附带 JSON、脏值不抛。
- `tests/web-field-scenario.mjs`：真机点「⋯ → 业务场景复制」与 source / dbdesign / shortcut 的
  Peek 边框按钮，真读剪贴板断言 SOP 关键词与定位复制不变。
- `tests/web-field-ref.mjs`：菜单项 / 按钮改名后的回归。

## [Unreleased] - 2026-12-21 字段定位一键复制（CLI 命令）+ 偏好附带原文（任务 #139）

### Added

- **「复制字段定位」通用动作**（块头「⋯」）：所有字段类型共用的同一个动作，复制一段能直接粘给
  AI / 终端的文本——**定位符**（`nx-sk://field/<条目id>/<key>`）+ **读条目命令**
  （`nx-sk entry get <条目id> --json`）+ **读字段命令**（按类型选：dbdesign → `dbdesign get --entry … --field …`、
  source → `source get …`、table → `entry table … --field …`，其余走 `resource resolve <定位符> --json`）。
  文本措辞只在 `src/shared/fieldRef.ts` 有一份。
- **偏好「复制字段定位时附带值」**（设置页「默认行为」，默认关）：打开后把字段当前值的原文 JSON
  一起复制（草稿未保存会注明）。**密文字段永远不附带原文**，命令也不自动加 `--reveal`——
  剪贴板内容可能被贴进聊天窗口/日志。
- **「查看字段」弹窗**多一行「定位」：展示定位符，并可一键复制同一段文本。
- **source / dbdesign 的 Peek 头部**各有一颗「复制字段定位」：这两个字段的正文在 Peek 子页里，
  块头「⋯」被面板盖住——用户原话「现在对于 source 和 dbdesign 的定位还是感觉很卡手」。

### Tests

- `tests/unit/field-ref.test.mjs`：每种字段类型的定位文本、专用读口、密文边界、附带 JSON
  （含超长截断与「草稿尚未保存」）、偏好默认值与读写。
- `tests/web-field-ref.mjs`：真机点块头「⋯ → 复制字段定位」与 source / dbdesign 的 Peek 按钮，
  真读剪贴板断言定位符 / 读命令 / 偏好开关前后的 JSON 差异。

## [Unreleased] - 2026-12-21 完整 RAG 服务表结构 + 复合唯一 + pgvector 识别（任务 #138）

### Added

- **`docs/fixtures/rag-schema.sql`**：一份可以直接导入画布的 **RAG 服务完整表结构**（15 表 / 134 列 /
  20 外键 / 47 条注释），覆盖 文档 → 版本 → 切片 → 向量、知识库（collections）、文档入馆关系、
  入库任务与任务日志、会话与消息、检索与召回明细、API 密钥，以及一张**枚举字典 `status_types`**。
  `nx-sk dbdesign import --field <字段> --sql @docs/fixtures/rag-schema.sql` 一条命令搬进画布。
- **`status_types` 枚举字典**：所有 status / type / kind 的取值不硬编码在代码里，统一登记为
  `(scope=表名.列名, code, label, is_terminal, sort_order)`；新增一个状态 = 插一行。
  这是「支持各种 status type 的表字段用于适配」的落点：前端筛选、后台流程、AI 读图取同一份枚举。
- **复合唯一约束 `table.uniqueKeys`**：`UNIQUE (doc_id, chunk_id)` / `UNIQUE (version_id, chunk_index)`
  这类联合唯一终于能表达（上一版只能写进评论让人手工补 DDL）。检查器选中表 →「复合唯一」勾两列即可加；
  DDL 导出成一条表级 `CONSTRAINT uq_… UNIQUE (…)`；SQL 识别把多列 `UNIQUE` / `UNIQUE KEY` 直接收进值；
  引用了不存在的列会进问题清单。
- **扩展类型识别**：pgvector 的 `vector(1536)` / `halfvec(2000)`、`tsvector`、PostGIS 的
  `geometry(Point, 4326)` 等方言外类型现在能解析（解析前临时加引号，值里存原文）。
  之前 `chunks` 表因为有 `vector(1536)` 列整张被跳过、退化成「列更少」的简易识别。

### Tests

- `tests/unit/dbdesign.test.mjs` 拆出 `dbdesign-sql.test.mjs`（SQL 识别 + 布局）与
  `dbdesign-fixtures.mjs`（共用的 RBAC 用例数据）——单文件行数预算（800 行）触发，职责没变。
- 新增：pgvector / 扩展类型识别与往返、复合唯一的解析 / 规整去重 / 坏列提示、
  `docs/fixtures/rag-schema.sql` 的端到端断言（15 表、关键形状、status 注释写明枚举、导出再识别一致）。

## [Unreleased] - 2026-12-21 dbdesign 换成真画布库 + AST 识别 SQL（任务 #137 反馈）

### Changed

- **画布换成 `@xyflow/react`（React Flow，MIT）**：上一版手写拖动 / 缩放 / 连线，效果浅。
  现在节点拖动、视口平移缩放、按列的连接点、连线路由、框选都由库兜住；
  表卡片只写「长什么样」，外键仍由列上的 `ref` 派生（边 id = `源列 → 目标列`）。
  - 每列**左右两侧各有 source / target 连接点**，边按两张表的相对位置挑出口侧——
    只放「右出发 / 左落点」时，指向左边表的外键会绕整张画布一圈（实测截图发现的）。
  - **从列缘圆点直接拖到另一列**即可建外键（`onConnect` → `linkColumns`）。
  - 拖动结束（`onNodeDragStop`）才写回 `table.x / table.y`，拖的过程不写值。
- **自动布局**（`@dagrejs/dagre`，MIT）：新增工具栏「自动布局」与 `dbdesign layout` action
  （`POST /api/dbdesign/layout`，`--direction lr|tb`，`--dry-run`）。按外键方向分层，
  被引用的表在左/上；坐标写回值，和手动拖表是同一份数据。
- **SQL 识别从正则换成 AST**（`node-sql-parser`，Apache-2.0，只在服务端）：
  `CREATE TABLE` / `ALTER TABLE … ADD CONSTRAINT` / `COMMENT ON TABLE|COLUMN` / `CREATE [UNIQUE] INDEX`
  都认；类型文本保留 `varchar(64)` / `decimal(10,2)` / `enum('a','b')` / `text[]` / `unsigned`；
  MySQL 的 `AUTO_INCREMENT` 记成 `bigserial`、表选项 `COMMENT='…'` 记成表注释；
  方言混写时先用另一方言重试。正则版**保留为兜底**（两个方言都不认时用，并给 warnings）。
- **新增 `dbdesign parse`**（只读、不落盘，`POST /api/dbdesign/parse`）：返回整份草图 + 识别统计。
  面板「从 SQL 生成」的预览走它——前端不打包 300KB 的方言解析器，预览与真正导入必然同源。
- `dbdesign import` 支持 `--layout auto|lr|tb|none`（默认导入后自动布局），`--sql @dump.sql` / `--sql -`
  （CLI 层新增 `file: true` 的 flag 能力，长脚本不再受命令行长度限制）。
- **外键级联动作**：`ref` 新增 `onDelete` / `onUpdate`（大写关键字），检查器给了两个下拉；
  DDL 导出拼 `ON DELETE … ON UPDATE …`，`dbdesign get` 的人读行也会带出来。
- **复合主键**：两列以上都标 `pk` 时导出收成一条表级 `PRIMARY KEY (a, b)`
  （上一版会逐列写 `PRIMARY KEY`，那是非法 SQL）；复合唯一约束识别时给 warnings，不静默吞掉。

### Not done（有意）

- **没有复制 drawDB / ChartDB 的源码**：两者都是 AGPL-3.0，而 nx-sk 是 MIT，复制会改变本仓库许可证。
  改为用它们同一层的库（React Flow / dagre / node-sql-parser）自己写薄适配，
  理由与对照表写进 `docs/dbdesign-references.md`。

### Tests

- `tests/unit/dbdesign.test.mjs` 新增 11 项：语句切分（引号 / 注释 / 美元引号 / 括号里的分号）、
  pg_dump 形状（ALTER 外键 + COMMENT ON + 数组类型）、MySQL 自增 / enum / 内联 COMMENT / 表注释、
  复合主键与复合唯一提示、正则兜底、方言混写重试、ON DELETE 往返、自动布局（LR / TB）、
  `dbdesign parse`（不落盘）与 `dbdesign layout`（写回坐标）。
- `tests/web-dbdesign.mjs` 换成 React Flow 后的选择器，并新增：拖连接点建外键后的边数、
  ON DELETE 落值、带 ALTER/COMMENT 的 SQL 预览与导入、自动布局按钮重排节点。



### Added

- 每条评论新增 **「复制给 AI」** 按钮（检查器的表 / 列评论区与「全部评论」列表都有）：
  复制的是**能一次命中的提示词**——条目 / 字段 / 评论位置 / 评论 id / 评论原文，加一条
  `nx-sk dbdesign get --entry … --field … --note <id> --json` 读命令与规范定位符
  `nx-sk://field/<entryId>/<fieldKey>`，并写明「改完 `dbdesign set --keep-notes` 整份写回、
  只动这条评论指向的对象、读不到就是面板还没保存」。措辞只在
  `src/shared/fields/dbdesign/prompt.ts` 里有一份（纯函数，无 IO）。
- `dbdesign get --note <评论 id>`：只回这一条评论 + 它挂的对象（`noteScope`，如 `users.email`），
  整张图仍然完整。人读输出只列最近 10 条评论且不带 id，AI 靠 `--note` 才不用猜是哪条。
  不存在的 id 直接报错并列出已有 id。

### Tests

- `tests/unit/dbdesign.test.mjs` 新增 4 项：提示词含定位符 / 读命令 / 原文 / 范围；缺 entryId 时
  降级成默认条目（不拼 `undefined`，也不给半截定位符）；多行评论用引用块 + brief 一行摘要；
  `dbdesign get --note` 只回一条、带 `noteScope`、坏 id 报错、不给 note 时行为不变。
- `tests/web-dbdesign.mjs` 扩展：授予 `clipboard-read` / `clipboard-write` 后真点按钮、
  真读剪贴板，断言提示词里有 `--entry <id>` / `--note n1` / `--json` / 位置 / 原文 / 定位符，
  且按钮回显「已复制」。

### Changed

- 按任务 #136 的第一条（「完成我的评价」）把「功能面板」条目里「向量数据库」字段的评论落实成设计：
  一张 `rag_chunks` 联合表（`doc_id` + `chunk_id` + `slice_method` + `content` + pgvector `embedding`
  + `token_count`），评论原文保留；另加一条评论记下「`doc_id` + `chunk_id` 要联合唯一，
  画布只有单列 UNIQUE，DDL 需手工补」。

## [Unreleased] - 2026-12-21 dbdesign 画布补齐功能与可见评论（任务 #135 反馈）

### Fixed

- 用户反馈「好多功能没实现、也没有评论功能」——截图里是一个孤零零的 `new_table`：
  评论实际藏在「先选中一张表」之后，画布上没有任何「加表 / 载入示例」入口，看起来像空壳。
- 画布左上角新增常驻工具栏：**＋ 新建表**（点了直接建表并选中，右侧就能改字段 / 写评论）与
  **载入 RBAC 示例**（任何时刻可载入），不再需要先回主页面删字段重建。
- 评论不再藏起来：**未选表时右侧显示「全部评论」列表**（可定位到对应表 / 列、可删、可给整张设计留言）；
  表卡片显示「N 条评论」徽标，列行显示「评论」徽标——一眼看到哪里有人写过批注。
- 补上原 SOP 提到的「DB 结构生成」：新增 `dbdesign import`（SQL → 画布草图，解析 CREATE TABLE 的
  列 / 主键 / 非空 / 唯一 / 默认 / 注释 / 外键；`--dry-run` 先预览；HTTP `POST /api/dbdesign/import`），
  面板右侧「从 SQL 生成」可粘贴 SQL、预览表/列数后替换画布。`export` 出的 SQL 再 `import` 回来，
  表 / 列 / 外键都能对上（往返单测）。

### Tests

- `tests/unit/dbdesign.test.mjs` 新增 5 项：SQL 导入解析 / 反引号与 decimal(10,2) / 空输入 /
  export→import 往返 / `dbdesign import` CLI 往返。
- `tests/web-dbdesign.mjs` 扩展：验证工具栏两个入口、全局评论列表、卡片评论徽标、
  面板里粘贴 SQL → 预览 → 替换画布 → 画出 2 表 1 外键，再恢复 RBAC 示例继续保存回读。

## [Unreleased] - 2026-12-21 收录两个开源 DB 画布参考项目（任务 #134）

### Added

- 按任务 #131 的 SOP 补做「先 clone 开源画布项目作为参考」：`nx-kv repo ref clone` 克隆
  **drawDB**（`drawdb-io/drawdb`，React 18 + Vite 的 ERD 画布 + SQL 导入导出）与
  **ChartDB**（`chartdb/chartdb`，React Flow 画布 + SQL 元数据导入导出）到
  `D:\a_other\nxkvrepo\`，登记为参考仓库并绑定 `nx-sk`，写了绑定描述；`nx-kv repo ref check` 通过。
- `docs/dbdesign-references.md`：记录两个项目地址、本地路径、HEAD、读过的关键文件
  （drawDB 的 Canvas/Table/useCanvas、ChartDB 的 canvas-context/导入导出弹层）与借鉴边界——
  只参考交互，不搬它们的数据模型。

## [Unreleased] - 2026-12-21 统一界面层级叫法：Peek 子页（任务 #132）

### Changed

- 回答「多模式的子页面标准名叫什么」：**Peek 子页**（代码名 `peek`）。它有**三种打开形态**
  （`side` / `center` / `fullpage`，菜单标签「侧边预览 / 居中预览 / 整页」），菜单标题叫**打开方式**；
  不再把「三视面板 / 三态子页面 / 次层 / 多模式子页面」当作标准名。
- `docs/field-architecture.md` 的 2.1 节改成「Peek 子页」，补了一张标准名 ↔ 历史别名对照表
  （主页面 / Peek 子页 / 形态 / 打开方式）；`docs/ui-modular-drag.md`、`grill`、`source/Composer`
  的旧称呼一并订正（菜单与冻结文案未动）。

### Added

- 随包手册 `B15-界面各层的标准叫法`：一句话回答标准名、词汇表、常见误解、字段 ↔ Peek 子页对应表；
  在 `SKILL.md` 与 README 的 B 序列路由表登记。
- `tests/unit/ui-naming.test.mjs`：钉住标准名在架构文档与 B15 中一致、旧口语名不作为标题、
  Peek 菜单冻结文案不漂移。

## [Unreleased] - 2026-12-21 新增 dbdesign 字段：数据库设计画布 + 评论 + DDL 导出（任务 #131）

### Added

- 新字段类型 `dbdesign`（标签「数据库设计（可视化画布）」）：值是一份自描述 JSON——
  表（画布坐标 + 列 + 表注释）、列（类型 / 主键 / 非空 / 唯一 / 默认值 / 列注释 / 外键 `ref`）、
  评论 `notes`（可挂在表、列或整张设计上）。
- 面板：主页只露一张摘要卡（设计名 / N 表 M 列 / 问题数），点开进入 Peek 全屏画布——
  表是可拖动的卡片（拖动结束把 `x/y` 写回值），外键连线按列的 `ref` 实时画出来；
  右侧检查器改表名 / 列属性、加外键（选中列点「加外键」再点目标列）、写评论，
  底部「导出建表语句」现场生成 PostgreSQL / MySQL DDL 并可一键复制；空态可一键「载入 RBAC 示例」
  （5 表 + 4 条外键 + 2 条评论）。
- 新模块 `dbdesign`（两端同源）：`dbdesign get`（读设计 + 问题清单 + 评论，可按表/列过滤）、
  `dbdesign set`（整份写回，`--keep-notes` 合并旧评论）、`dbdesign note`（追加一条评论）、
  `dbdesign export`（PostgreSQL / MySQL 建表语句，`--dialect` / `--drop`）——
  CLI 与 HTTP 路由复用同一份 service；AI 用 `get` 读到人写的批注、改完 `set` 写回。
- 类型推断：`--set 设计={schema:"nx-sk/dbdesign@1",…}` 或 `{tables:[…]}` 自动登记为 `dbdesign` 字段。
- 文档：`docs/field-notion-ux.md` 第 20 节、随包手册 `B14-数据库设计`、`docs/field-architecture` 类型计数 19 → 20。

### Tests

- `tests/unit/dbdesign.test.mjs`：解析 / 问题清单 / 两种方言 DDL（含跨方言等价替换与引号转义）/
  类型推断 / 行为钩子 / `dbdesign set→get→note→export` CLI 往返。
- `tests/web-dbdesign.mjs`：浏览器里载入 RBAC 示例 → 拖动表 → 选列加外键 → 写评论 →
  导出 PostgreSQL / MySQL DDL → 保存回读 → 刷新后连线数一致。
- `tests/smoke.mjs`：CLI 写一条 + HTTP 读一条（`/api/dbdesign`、`/api/dbdesign/ddl`）。

## [Unreleased] - 2026-12-21 隐藏退役的「条目扩展」系统字段（任务 #129）

### Fixed

- 条目页「已从本条目移除」管理条不再常驻旧版 `ext` 系统字段「条目扩展」：v11 早已退役该类型，
  但历史残留行（v16 后 key 为 `f_<hash>`）仍被当成已脱离字段下发。读侧统一忽略 `type='ext'` 行与只装它的
  `extGroup` 容器（结构树 / 字段定义 / values / detachedFields），行与值仍留在库里不静默删除；
  克隆条目时不复制这类遗留行。
- 「已从本条目移除」chip 的悬浮提示不再暴露内部字段 id。

### Tests

- `tests/unit/retired-ext-field.test.mjs`：退役 ext 行隐藏、全量重写保真、克隆不复制、extGroup 带正常子块时不藏。

## [Unreleased] - 2026-12-21 随包 skill 重构：A 序列收敛为「存 / 读 / 存」三篇

### Changed

- **`assets/nx-sk/references/` 的 A 序列从 12 篇收敛为 3 篇**（B 序列 13 篇保持「一个字段一篇」不变，只同步交叉引用）：
  - `A01-领取source命令`（存）：`task list` / `entry source` 领命令 → 默认作用在 **source 所在条目**，
    并 `setting set --set defaultEntry=<条目>` 把它设为默认条目（后续会话也基于它）→ 执行 → `task mark` 回写状态与结果；
  - `A02-定位条目`（读）：用户指路或 `entry route`（Jev / heuristic）定位条目 → `entry get` / `entry fields` 读信息
    → 设为默认条目；Jev key 的设置表口径同步迁入本篇；
  - `A03-命令案例模板`（存）：不同结构的可复制写入命令模板（标量 / 密文 / 图文 / 附件 / 引用 / 表格 / 结构清单 /
    快捷键 / 对齐确认单 / AI 回答 / 快速响应 / 容器布局 / 子条目 / 原始资料 / 部署配置）。
- 旧的 A04–A12 从 A 序列移除（内容按新口径吸收进 A01–A03 与 B 篇，git 历史可查）。
- `SKILL.md` 的 A 路由表改为 3 行；README 的 skill 路由表与示例同步。
- B01 的 `entry add-field` 示例改成当前 CLI 的 flag（`--name`，去掉不存在的 `--key` / `--label`）。

### Tests

- `tests/unit/skill-series.test.mjs` 改按「A 序列 = 3 篇」断言（路由表去重后恰好 3 条）；
- `tests/unit/jev-key-doc.test.mjs` 的 Jev key 手册路径改到 `A02-定位条目`。

## [Unreleased] - 2026-12-21 侧栏底部删除重复的「条目」工具入口（任务 #127）

> 用户口径（附图，箭头指向侧栏底部高亮的「条目」）：「这个条目入口 直接删了吧 左侧已经有树了」。

### Removed

- **侧栏底部工具导航里的「条目」入口**：条目视图在 `VIEWS` 里标 `tab: false`，
  不再进 `nav.tools`——底部工具导航只剩「附件 / 设置」，收起成 icon 轨时也同步少了这个图标。
  条目视图本身仍保留为首页内容（`order` 最小，没选过 / 未知视图 / `#/entries` 深链照常落到它），
  条目导航只走左侧目录树（承接 #113）。

### Tests

- `tests/web-no-entry-list.mjs` 新增断言：`.sb-tool` 只剩 `['附件', '设置']`，
  轨上 `.sb-rail-act` 不再有「条目」，`#/entries` 深链仍正常打开条目视图。

## [Unreleased] - 2026-12-21 条目页右栏贴底对齐、完整条目不留空提示条（任务 #126）

> 用户口径（附图）：「这个下面怎么有一段空的 没有对齐 大纲显示没对齐底部」。
> 截图是卡片视图条目页底部：右侧「大纲」栏的底边比正文内容高出一大截，正文结束处到
> 窗口底部也空出一条带虚线的空白。

### Fixed

- **右栏（大纲）底边对齐**：右栏是 `position: sticky; top: 0`，相对的是 `main.body`
  滚动区而不是窗口顶——上面真正占掉的只有面包屑（约 37px + 可能的置顶条），旧上限
  `max-height: calc(100vh - 140px)` 按 140px 余量估，页面一滚动右栏底边就悬在视口上方
  60~100px。改为 `EntryOutlineRail` 按滚动区实测写入 `--rail-max-h`（滚动区可见高度 −
  右栏当前在滚动区里的上偏移 − `.cols` 底部内边距，随 scroll / resize / ResizeObserver 更新），
  没滚时底边贴住视口底部内边距，吸顶时正好与正文列底边对齐。
- **空提示条退场**：`.entry-hints` 以前无条件渲染，完整条目（没有「没填」也没有「已标不填」）
  只剩一个空的 `.pad`（20px 空白）。现在只在真有内容可报时才渲染；有未填字段的条目照常显示。
- 末尾「新建分组」的虚线入口（`.blk-group-rail--tail`）保留——截图里那根短虚线就是它，
  是「在末尾新建分组」的可点热区（`tests/web-tree.mjs` 有回归）。

### Tests

- `tests/web-ide-shell.mjs` 新增用例：短视口下长条目滚到底，右栏底边与正文列底边误差 ≤ 2px、
  未滚时不超视口且贴住底部；完整条目 `.entry-hints` 不渲染，有未填字段的条目提示条仍在。

## [Unreleased] - 2026-12-20 资源引用字段改名 reference + 支持 URL 定位（任务 #124）

> 用户口径（第 2 轮反馈原文）：「增强一下 这个类型支持url的相关定位 比如file / http资源定位」
> 「不要叫debug了 叫做reference，表示对资源定位的引用 而不是自己持有原始文件」。

### Changed

- **`debug` 字段类型改名 `reference`**：语义是「对资源定位的引用，而非自己持有原始文件」。
  清单 / 标签 / 后端行为与 seal / 前端控件与 doc 适配 / 检索 `scope` 全部切到新名；
  旧名 `debug` 经 `canonicalFieldType()` 在读边界收口——老 store 的 `type:'debug'`、老脚本
  `--type debug`、`scope=debug` 一律照常工作，不改磁盘数据。CSS 类名 `dbg-*` 与
  `.doc-field-debug` 刻意保留（改名不改选择器，样式与既有测试不受影响）。
- **引用字段支持外部 URL**：值 `{v, refs}` 的 `refs[]` 除内部 `nx-sk://entry|field|file/…` 外，
  新增 `http://` / `https://` / `file://` URL；只引用位置、不下载/持有文件。新增零依赖
  `src/shared/ref.ts` 的 `parseRefUrl`（白名单 scheme、4096 上限、脏输入返回 null 不抛），
  与 `locator.ts` 分治（段规则与长度上限不同）。非法项按既有纪律丢弃进 `warnings` 不炸。
- **`resource resolve` / `resolve-batch` 支持 URL**：`kind:'url'`、`exists:true`、原样 `href`，
  不查库、不抛；`refs()` 仍只把 `nx-sk://file/<id>` 算附件引用，附件中心/导出口径不变。
- **面板**：URL chip 内联显示链接摘要（不走 resolve-batch 往返）；点 http(s) 新标签打开
  （`noopener,noreferrer`），file 协议复制路径（浏览器禁止从 http 页面跳转）；检索面板加
  「粘贴 URL 即引」入口（外部资源搜不到，只能贴）。悬浮预览给 URL 摘要。

### Tests

- 新增 `tests/unit/reference.test.mjs`（10 条）：URL scheme 白名单/丢弃、与 locator 混写、
  `refs()` 不算附件、`resolve` 不查库、旧名 `debug` 的 behavior/seal/coerce 全部归一到
  `reference`；同步更新字段结构 / doc 适配测试断言。单测 389/389 绿。

## [Unreleased] - 2026-12-19 页面不再展示条目 id（任务 #122）

> 用户口径（附图）：箭头指向条目页正文顶栏的 `e_mwp44evp06ee82a5`，「不需要在页面里面显示这个」。

### Changed

- **条目 id 退出页面展示**：`EntryDetailColumn` 顶栏不再渲染 `draft.id`（卡片 / 文档视图都不显示），
  右栏 `EntryOutlineRail` 属性区也删除 `id` 行（原 `.rail-id` 样式一并移除）。
  内部 id 是系统哈希，对阅读是噪音；需要定位 / 贴给 agent 时仍走「更多 → 复制条目定位」。
- 连带清掉只服务于顶栏 id 的 CSS（`.entry-doc .colhead .mono`）与 `docs/ide-shell.md` 的属性清单描述。

### Tests

- `tests/web-ide-shell.mjs` 新增断言：正文顶栏与右栏属性都不包含当前条目 id，且右栏无 `.rail-id`。

## [Unreleased] - 2026-12-19 资料袋 Peek 收小字、立主次（任务 #121）

> 用户口径（附图）：「这个页面小字太多 没有注册 fix一下」（按「没有主次 / 层次」理解）。
> 截图是 source 资料袋 Peek：满屏 10–12.5px 灰字，状态 / 时间 / 原文各重复两三遍，
> 两行 10.5px 说明句常驻，右侧没有一眼能抓住的主信息。

### Changed

- **右侧正文立主次**：标题升到 13.5px/600，窄抽屉里省略号截尾（不再逐字竖排）；
  命令原文升到 13.5px 墨色（主信息）；命令条目不再在面板下面按 markdown 重复渲染一遍；
  「领取并执行」改用常规按钮，人工标记按钮收进分隔线后的图标组。
- **元数据只说一遍**：命令状态标只在命令面板出现（去掉标题行里的重复状态标）；
  标题行不再重复显示时间（左侧清单已有），面板头部的「入袋时间」也随之删除。
- **小字退场**：`.cmd-panel-note` 两行 10.5px 说明收进 `InfoDot`（悬停查看）；
  左栏写作区去掉常驻的「新的一条（markdown）」小字（编辑态才显示「正在编辑这条文字」）；
  「加入（Ctrl+Enter）」收成「加入」（快捷键进 title）；文件入口与插图入口并进同一行；
  状态标与清单时间从 10px 抬到 11px，正文 markdown 13px。

### Tests

- `tests/web-source-command.mjs` 新增断言：标题行无重复状态标、命令面板只有一个状态标、
  命令原文不再重复渲染、`.cmd-panel-note` 退场且说明在 InfoDot 里、命令原文字号 ≥ 13px。

## [Unreleased] - 2026-12-19 source 字段悬浮控制 chip 归位（任务 #120）

> 用户口径（附图）：「这个 source 的 field 这个通用字段控制按钮的悬浮 出现错位 修复」。
> 截图里鼠标悬浮在 source 输入框上时，通用字段控制 chip（把手 + ⋯ 菜单）骑在圆角边框上，
> 并压住工具栏右端的发送键。

### Fixed

- **source 的通用字段控制 chip 不再错位**：`.blk-head--float` 从「块中线居中」
  （`top: 50%`）改为贴在输入区右上角内侧（`top: 11px; right: 17px`）——右缘与发送键对齐、
  顶缘与输入区对齐，完整落在输入框内部，不骑边框也不压发送键。就地清单展开后
  chip 仍钉在同一处，原先 `.blk:has(.source-field.expanded)` 的特例随之删除。
- **输入区右侧给 chip 留位**：`.src-composer-input` 的 `padding-right: 56px`，
  长命令文本换行时不会钻到 chip 下面。

### Tests

- `tests/web-tree.mjs` 新增断言：悬浮时 chip 可见、四边都在输入框内侧、右缘与发送键对齐、
  顶缘与输入区对齐、不与发送键相交，且输入区右侧留出 chip 宽度。

## [Unreleased] - 2026-12-18 source 命令任务：ack、队列、状态机与历史（任务 #117）

> 用户口径：「source 字段对于命令的输入需要进行 ack 回调」「支持快速通过 CLI 查询出需要
> 完成的命令，以及自动提示词封装」「在 peek 实现历史记录管理」「任务有状态
> 草稿-等待-完成-删除，这部分状态机可以参考 nx-kv」「命令的原文和完成结果都需要记录下来」。

### Added

- **命令任务状态机**扩到五态：`draft` 草稿 → `pending` 待领取 → `done` 已执行 /
  `failed` 执行失败 → `deleted` 已删除（**软删**，命令与结果留在袋里）。
  合法转移只有一份（`shared/fields/source/command.ts` 的 `COMMAND_STATUS_TRANSITIONS`）：
  已删除不能直接变已执行，必须先 `pending` 找回；非法转移由 CLI 与面板一起拒绝。
- **入袋回执（ack）**：新命令 `nx-sk task add <条目> --command "…" [--status draft]`
  输入即返回 `ack`（条目 / 字段 / 资料 id / `locate` / 回写命令 `mark`），命令条记 `ackAt`；
  `source add --text "nx-sk …"` 也走同一条口径。面板输入框入袋后显示「已入袋 · 待领取 · 资料 id」。
- **全局队列**：`nx-sk task list` 跨条目列出待领取命令（`--status` 支持组合 / `all`，
  `--entry` 限定条目），每条带定位串、回写命令与面板深链；`--prompt` 输出可直接粘贴给
  外部 AI 的提示词（条目 id / 标题 / 字段 key / 资料 id + 回写命令）。
- **任务历史与进度**：`nx-sk task history <条目>` 按字段历史版本还原每条任务的
  「入袋 → 状态变化 → 结果」事件链，并给出完成数 / 百分比；面板资料袋 Peek 右上角
  「历史」按钮打开同一份数据（新 `GET /api/entries/:ref/task-history`）。
- **面板命令面板**补齐人工标记：完成 / 失败 / 待领取 / 退回草稿 / 软删（只给合法转移），
  显示入袋时间与执行结果；`entry source-mark` 增加 `task mark` 别名。
- **标准 SOP**：`docs/source-command-sop.md`（输入 → ack → 队列 → 执行 → 回写 → 历史），
  随包 skill 的 `B05-原始资料` 同步更新。

### Tests

- 新增 `tests/unit/source-task.test.mjs`（状态机 / 转移矩阵 / ack / 全局队列 / 提示词 /
  回写与软删 / 历史进度 / source add 回执 7 项）。
- `tests/unit/source-command.test.mjs`、`source-command-cli.test.mjs` 等既有断言保持全绿。


## [Unreleased] - 2026-12-18 source 第一层去重：一个入口、一句提示（任务 #116）

> 用户口径（附图）：「你觉得好看吗 ?? 完全是混乱的 而且小字太多了」。
> 截图里同一个空袋子被说了三遍：输入框工具栏的 `＋ · ▾ · 空`、下面独立的
> 「原始资料 0 （空）」折叠条、再下面一句「袋子是空的。点上面这一行……」

### Changed

- **source 只剩一台控件**：资料袋入口（「原始资料 · N 条」文字按钮）、就地清单箭头、
  条数 / 待领取、发送全部收进输入框底部工具栏；删掉输入框下面那条独立的
  「箭头 + 折叠条」入口行——同一个「空」不再说三遍。
- **小字退场**：占位文案从一整条 CLI 示例收成「输入命令，回车入袋」（示例移进 title）；
  空袋不再显示「空 / （空）」与说明句，就地清单的箭头在空袋时直接不出现；
  资料袋按钮压成 12.5px / 500 字重，不跟输入内容抢注意力。
- **文档模式只留轻入口**：doc 下不再渲染命令输入框（读文档时正文中间不摆表单），
  回到「箭头 + 资料条」一行；空袋仍只在 hover / focus 时出现。
- 入袋构造改用 shared 的 `makeCommandItem`（页面不再自己拼条目形状）。

### Tests

- `tests/web-tree.mjs`：入口选择器跟到 `.src-composer .source-strip` / `.src-composer-caret`，
  箭头状态改断言 `aria-expanded`（不再依赖 ▸/▾ 字形）；条数断言改为「N 条」。

## [Unreleased] - 2026-12-18 source 输入框成为字段第一层（任务 #115 反馈）

> 用户口径：「复刻这个输入框……整体的这种输入框的呼吸感可以迁移」；
> 「这个是作为 source field 的第一层显示呀，peek 页面还是需要保留 存储各种信息」。

### Changed

- 命令输入框从「条目顶部另起一条」改为 **source 字段自身的第一层显示**：
  大圆角、留白足、输入区随内容长高（最多 6 行），聚焦时整块亮起主题色浅阴影；
  底部工具栏：`＋` 打开资料袋、`▾` 就地展开清单、`N 条 / N 待领取`、右侧圆形发送键。
  回车入袋（Shift+回车换行），仍不调 LLM、不自动执行。
- 入袋逻辑收进 source 控件（不再由条目页转发），折叠条与 Peek 原样保留——
  清单 / 正文 / 命令状态 / 领取并执行仍在第二层。
- 新增 `send` 图标（向上箭头）；删掉旧的 `.cmd-bar` 与页面级 CommandBar。

## [Unreleased] - 2026-12-18 source 字段可放命令条目（任务 #114）

> 用户口径：「这个 source 可以提交命令的条目，这样我只需要让 AI 触发、领取 source 字段，
> 就能完成一个条目的搭建」。底层不接 AI SDK——它只是**读**：外部 AI 用 CLI 领取命令。
> 只改代码，不动生产数据；不发版。

### Added

- **条目头部命令输入条**：主视图顶部一行输入框（线条风、透明底），输入 nx-sk 命令后
  回车即**入袋**（source 字段追加一条 text item，状态待领取）；不调 LLM、不自动执行。
  每个条目本来就自带 source 字段且是结构树第一块，命令条因此常驻头部。
- **命令条目的状态机**：待领取 / 已执行 / 执行失败；结果单独记（`result` / `executedAt`），
  **命令原文一个字都不改**。命令条目按队列处理，两条相同的命令不会互相「取代」。
- **AI 侧的 CLI 读写口**：`entry source <条目> [--status pending]` 列命令（id/状态/原文/结果）；
  `entry source-mark <条目> <itemId> --status done|failed [--result 文本]` 回写状态。
  `entry get` 里每条命令显示为 `[命令·待领取] …`，AI 一眼看出哪条还没领。
- **面板「领取并执行」**：选中命令条目后可真执行，走 `POST /api/cli`（actionId + ctx），
  但**只认白名单**：`entry add` / `entry add-field` / `entry update`；白名单外、参数不全
  或有歧义一律不执行，把原因写进结果并标「执行失败」。另有 ✓ / ✗ / ↻ 人工标记兜底。

### Fixed

- **回写后重读不再用过期草稿覆盖**：`load(preserve)` 以前会用上一帧的草稿副本 setDraft，
  同一拍才写入的改动会被冲掉（命令入袋后界面不显示、库里却有）。现在保草稿时不再 setDraft。

## [Unreleased] - 2026-12-18 删除条目页的重复列表视图（任务 #113）

> 用户口径（附图）：那个页面「连分页都没有」，而且「条目面板和左侧的树是冲突的，
> 把这个条目列表的视图删除掉吧」。只改代码，不动数据；不发版。

### Removed

- `pages/entries/EntryListColumn.tsx` 与条目页里的列表列：条目导航从此**只走左侧目录树**。
  同时删掉它带来的 listW 拖宽状态、列表内换序、`.col-splitter` / `.list-filter` /
  `.chip-filter` / `.entry-list-col` 的死 CSS，以及 `ViewProps.listHidden`（App 不再按
  侧栏状态显隐第二份列表）。侧栏收成 icon 轨 / 隐藏态时，轨上的目录入口与
  「新建条目」按钮仍是导航兜底。

### Changed

- `tests/web-ide-shell.mjs` / `tests/web-cursor.mjs`：把「列表列筛选 / 列表列拽线」的断言
  换成「列表列不存在 / 右栏大纲拽线」的断言（全局 col-resizing 契约仍在）。
- 新增 `tests/web-no-entry-list.mjs`：三态下都无 `.entry-list-col`，侧栏树点行能切正文，
  轨态仍有新建入口（截图 `.tool/present/113/entries-no-list.png`）。

## [Unreleased] - 2026-12-18 残留清理（任务 #112）

> 口径：「哪些设计是残留的就改删就删；单测也是该删就删」。
> 只删死设计 / 死用法 / 恒真测试，不动正在工作的代码与数据；不发版。

### Removed

- `docs/design/sidebar/`（任务 #31 的三版 HTML 高保真原型 + README）：侧栏三态早已由
  #33 / #34 / #35 落地到代码，原型只被自己的 README 引用，属于设计残留。
- `tests/unit/argsafe.test.mjs` 两条恒真测试：一条只断言局部对象
  `Object.keys({a,b}).length === 2` / `.value === undefined`（不碰任何被测代码），
  一条只是把前面已测过的 `parseStdinValue('-')` 再测一遍却挂着「CLI 解析层」的名字。

### Changed（残留用法 → 当前用法）

- `README.md`：清掉 v15 已删除命令的「当前用法」教学——`template *` / `transfer *`
  的导出导入示例块、`entry search --template`、`file list --template`、
  `entry get --template`、旧「模板同步」口径；换成 `entry add-field` /
  `file list --entry none` / 停服复制整库等现行做法。skill 路由表换成实际存在的 ref
  （A09 备份与搬库、A10–A12、B01–B13）。

### Added（覆盖）

- `tests/unit/readme-residue.test.mjs`：钉住 README 不再把已删除命令 / flag 当当前用法教，
  且 skill 路由表列的 ref 都存在（用 HEAD 里的旧 README 实测会红：4 处残留用法）。
- `tests/unit/skill-series.test.mjs`：B 序列字段手册清单补上 `B13-快速响应`
  （quick 字段是 #105 起的高频工作台，之前漏在清单外）。

## [Unreleased] - 2026-12-18 quick 工作台的 UI 统一规范（任务 #111）

> 用户口径：不要渐变 / 色块，按钮线条风；列表必须有 filter，最后一个元素是「添加」；
> 列表项操作用 SVG 图标；可撤销的不反复确认；展示列表可拖拽且有手柄；面板支持拽线、
> 展开收起。只改代码，不动生产数据；不发版。

### Changed

- **quick（快速响应）工作台的历史区重写**：新增关键词 + 状态 filter；
  最后一个元素是「＋ 新一轮」；每行提供**拖拽手柄**、展开/收起、复制/删除两个 SVG 图标；
  删除**可撤销**（直接删 + toast「撤回」，不弹确认框）。
- **两栏分界与历史区上沿都能拖着改大小**（拽线），版面按字段 key 记在本地，
  下次打开还在；历史区整体也能折叠。
- 样式回归线条风：按钮透明底、悬浮主题色浅阴影，删掉面板里的浅色块与阴影；
  图标统一从 `asset/icon` 出（新增 `chevron` 一颗），不在组件里另画 SVG。

### Fixed

- 可见的「复制」文字按钮换成 SVG 图标按钮（与全站图标纪律一致）。

## [Unreleased] - 2026-12-18 右下角「已保存」不再源源不断（任务 #110）

> 用户口径：「右下角源源不断显示已保存 已经干扰了正常操作」。
> 只改代码与文案，不动生产数据；不发版、不 bump version。

### Fixed

- **自动保存不再变成 endless 的 PATCH 链**（真正的根因）：面板判断「这个字段改了没」用的是
  `JSON.stringify` 逐字比较，**认键序**。而服务端写入时每个字段类型都会过一遍自己的归一
  （`coerce`），归一会重排对象的键、丢掉没填的键——于是面板手里那份与服务端存的那份
  「语义一样、键序不同」，被逐字比较判成「有改动」。脏值永远清不掉 → 自动保存每 800ms
  存一次 → 每存一次弹一条「已保存 N 处改动」→ 右下角堆成一片挡住操作。
  现在脏值比较走**稳定序列化**（`src/shared/json.ts`，对象键按字典序排），
  并在自动保存前再叠一道闸门：**跟刚存过的那份一样就不存**。
  手动保存 / 自动保存 / 面板回写三条路径共用同一份算法与同一道闸门
  （新模块 `src/web/frontend/pages/entries/useEntrySave.ts`）。
- **quick（快速响应）面板写出的值与服务端存的值同一份形状**：面板交出去的值先过一遍
  `parseQuick`（与服务端归一同一份契约），不再出现「面板一份、服务端一份」。

### Changed

- **右下角提示只留一条、不堆叠**：同一条提示（同一个 key，或同一条文案）再来一次时
  **就地换文案并重新计时**，不再新起一条；右下角同时最多 3 条（超出的挤掉最老的一条，
  带「撤回」的那条最后才动）。
- **普通提示不再拦点击**：只有带「撤回」按钮的提示才接鼠标事件——压在右下角时
  不会挡住它下面的按钮（用户反馈里被挡住的正是「再生成一次」）。

## [Unreleased] - 2026-12-15 清理 #109 的两项代码遗留

> 只改代码与文案，不动生产数据里的条目 / 字段 / 附件；不发版。

### Changed

- **退役 `settings.navTree`**：这是一份指向 v15 之前 section id 的旧导航树 JSON，全仓已无读侧。
  把 `navTree` 加进 `src/core/store-shape.ts` 的「退役设置键」名单（与 `navGroups / navHidden /
  navOrder` 同批），加载时从内存 settings 收口、下一次写入时从库里物理删掉。
  删除值 635 字节（4 项数组），删前已另存到仓库外可见的 `.backup/navTree-20261215/`
  （该目录由 `.gitignore` 的 `/.backup/` 挡掉，不进 git）。

### Fixed

- **`entry remove` 帮助文案**：原文「写前自动留快照」与实现对不上——本地备份功能早已移除。
  改为说明「不会自动留快照，回滚只能靠自己做的整体备份」。README 里 `key remove` 的同一句
  过期说法一并改掉。

## [Unreleased] - 2026-12-15 生产数据整理（任务 #109 第 1 轮）

> 口径：先整体备份，再清理没用的条目、整理层级与文件夹逻辑、补齐描述、该删的字段删掉。
> 仓库公开，备份与个人信息一律不入库。

### Changed（本机生产数据 · 计数口径，详见 `docs/data-cleanup-2026-12-15.md`）

- **先备份**：整库快照（`VACUUM INTO` + 原样 `db/wal/shm` 副本）+ `.vaultkey` + `files/` 附件原件，
  落在仓库内 `.backup/<时间戳>/`，并加 `.gitignore` 规则 `/.backup/` 挡掉——
  **物理上在本仓库工作树里，git 历史里一个字都没有**。备份已验证可还原（复制成临时 home 后
  `health` / 读值 / 解密都正常）。
- **删了 21 个测试/演示残留条目**（61 → 40）：删除前逐条确认过——全库逐值扫描**外部引用 = 0**、
  全部无子条目、有值的字段逐个看过要么是空要么是占位内容。其中一条的备注里写着
  一行盗版 Windows/Office 激活命令，一并删掉。
- **删了 24 个字段 + 18 个空容器**：走 `entry remove-field` 的**脱离**语义（值保留、可 `--restore`），
  清掉的包括测试字段、空的历史遗留 `ext` 字段、`g1/g2/g3` 占位容器与「未命名」容器。
- **理层级**：每层 sort 统一成 10/20/30…（原来根级 10~21 后直接跳到 50/60/90/130~148）；
  24 个容器标题从占位名（`main`/`g1`/`extra`/`access`/`detail`）改成中文块名；
  1 个空字段从正文根级移进它该在的容器。**没有新建分类目录**——现有分类是用户在用的心智模型。
- **补描述**：40 个条目现在全部有 `desc`（`entry list --missing-desc` → 0），
  改了 13 条与内容对不上的描述。
- **验证**：整理后与备份**逐字段**比对，留存 40 条**值丢失 0 / 值变化 0 / 结构丢失 0**；
  CLI（`health`/`entry tree`/`entry list`/`entry get`/`key list`）与面板
  （`/api/health`、`/api/tree`、`/api/entries`、`/api/entries/:id`、`/api/keys`）均正常；
  单测 347 通过、冒烟 28 通过。

### Fixed（文档）

- `entry remove` 的帮助文案写着「写前自动留快照」，但代码里**已经没有本地备份功能**
  （`src/core/paths.ts` 注明「本地备份功能已移除」）。文案与实现对不上，先记在
  `docs/data-cleanup-2026-12-15.md` 第七节，本次不动代码。

## [Unreleased] - 2026-12-15 全局光标不再被压成左右箭头（任务 #108）

> 用户口径：「怎么光标显示变成了左右移动的光标」。

### Fixed

- **全局光标**：页面一加载 `body` 就永久带着 `col-resizing` 类，于是
  `body.col-resizing *` 把**全站所有元素**的光标强制成 `col-resize`（左右箭头），
  并连带 `user-select: none !important` 禁掉全站选字。根因在
  `appSidebar/useSidebarShell.ts`：任务 #34 把侧栏拖拽的 window 监听改成**常驻**后，
  `document.body.classList.add('col-resizing')` 仍留在那个常驻 effect 里——
  类只在 effect 卸载（组件卸载）时才摘，等于「页面一开就摘不掉」。
- 改法：类**跟着拖拽会话走**，不再跟着 effect 生命周期走——
  `startSbDrag` 起拖时挂、`up` 收尾时摘、effect 卸载且会话还活着时也摘。
  `up` 里保留「会话为空就直接返回」的早退：另外三个 splitter（条目列 `.col-splitter`、
  右栏大纲 `.rail-resizer`、附件袋分栏）**共用同一个类名**，谁都不能替谁摘。
- 补 `blur` 兜底：在窗口外松手时 mouseup 收不到，靠失焦收尾，避免类卡在 body 上。
- 拖拽手感本身没动：`.sb-resizer` / `.rail-resizer` / `.col-splitter` 这几条命中区
  悬停时**仍然**是左右箭头光标（这是它们本来的意思）。

### Added（测试）

- `tests/web-cursor.mjs`：钉三件事——① 首屏 `body` 不带 `col-resizing`
  （光标 `auto`、`user-select` 不为 `none`）；② 真拖一次侧栏拖拽线：拖拽中有类且光标是
  `col-resize`，松手后类被摘掉、宽度仍落盘；③ 条目页 `.col-splitter` 拖拽时类不被
  侧栏误摘（同类名共享的边界）。

## [Unreleased] - 2026-12-14 UI 线条风与交互体验（任务 #107 第 1 轮）

> 用户口径：不要渐变 / 不要色块 / 按钮优先边框线条风（内外同色，悬浮主题色浅色阴影）；
> 列表必须有筛选、最后一个是「添加」、行有拖拽手柄；图标走统一 SVG 目录；
> 可撤销的操作不反复确认，删除给「撤回」；粘贴即自动生成。

### Changed（视觉：色块 → 线条）

- **按钮**：`.btn` 改边框线条风——透明底、1px 描边、文字用强调色；悬浮加一层
  **主题色浅色阴影**（新 token `--shadow-hover`），不再铺整块底色。`.btn.ghost` / `.btn.danger`
  同口径（danger 用语义红描边）。按下轻微下沉。
- **标签**：`.tag` 透明底 + 1px 描边；`.tag.strong` / `.tag.bad` 改用描边 + 语义色文字。
- **选中态**：`.row.selected` 从铺底色改为**左侧一条主题色竖线**；`.tab.active` 改为**底部主题色线**；
  `.chip-filter.on` 改为描边 + 强调字色。全站「区域」只用 1px 线条表达，不做岛屿。
- **渐变退役**：快捷键库全屏热力键盘画布的 `radial-gradient` 改纯色（全站唯一一处渐变）。
- `effects.css` 删掉浮雕投影三件套（`--shadow-relief*`，已无引用），只留悬浮光与浮层阴影。

### Added（交互）

- **粘贴即生成**（quick 工作台）：左栏粘贴纯文本自动触发一轮生成，不必再点按钮；
  流式中或粘贴文件时不接管。
- **条目列表**：每行加**拖拽手柄**（`grip` 图标，悬浮才显），拖动行到另一行上缘即重排
  （走已有的 `entry.move` action，同父级）；列表**最后一个元素固定是「新建条目」**（不参与筛选计数）。
- **可撤销删除**：普通字段「移除」不再弹确认框，直接移除并给一条带**「撤回」按钮**的 toast
  （8 秒内可点；走 `fields DELETE {restore:true}`）。扩展字段（连值一起删）仍走确认。
  toast 组件支持 `undo` 参数（`toast(msg, kind, { label, run })`）。
- **SVG 图标补齐**：`asset/icon` 新增 `grip` / `trash` / `undo` / `swap` / `arrow-right`，
  并把侧栏「＋」、空块「转类型 ⇄」、块拖拽手柄、quick 卡片的「⇄ / →」等文字字形换成 SVG 图标。

### Fixed（测试）

- `consistency.test.mjs` 的「视图 body 键」断言改为按**字面量段数最接近**匹配 action，
  与运行时路由的精确段匹配一致（此前 `/api/entries/:ref/move` 会被误判成 `block-move`）。

## [Unreleased] - 2026-12-14 quick 字段（左贴右答）+ LLM 基础设施（任务 #105）

> 用户口径：仿翻译器截图——左边粘贴、右边流式出答案；提示词自己定义（模板语法）；
> 连接信息存设置表；**不要手写 HTTP，用 SDK**；把 Jev 与 LLM 请求相关的封装按 DDD 分层。

### Added

- **字段类型 `quick`（快速响应）**：左「输入」右「输出」两栏工作台，中间可对调；
  提示词是用户自己的模板（`{{input}}` / `{{text}}` / `{{正文}}`，不写占位符则正文接在后面）；
  右侧流式逐字出现，完成后这一轮连同「实际发出的提示词」一起追加进值里的 `turns`。
  - 主页面只露一张状态卡（模板摘要 + 轮次数），点开进入 Peek（默认整页，可切侧边 / 居中）。
  - 值 = `{prompt, input, output, status, turns[]}`：历史内嵌在字段值里，
    导出 / 搬库 / 看历史只有一份真相；空文档不落盘。
  - 面板完成后自动落盘一轮；可「停止 / 复制 / 收进历史 / 载回某一轮」。
- **`src/core/llm/`（DDD 分层）**：`domain`（词汇 + 错误分类）← `application`（`streamChat` / `collectChat` + 端口）
  ← `infrastructure`（唯一 import `ai` / `@ai-sdk/*` 的地方，动态 import；设置表 → 连接）。
  组装根 `index.ts` 只暴露 `llmChat` / `llmComplete`。详见 `docs/llm-infrastructure.md`。
- **依赖**：`ai@5.0.299`、`@ai-sdk/openai-compatible@1.0.65`、`@ai-sdk/anthropic@2.0.117`。
- **设置项**：`llmProvider` / `llmBaseUrl` / `llmModel` / `llmApiKey`（明文，与 Jev key 同一条纪律）；
  环境变量 `NX_SK_LLM_API_KEY` 优先；设置页新增「大模型」页（平台 / 地址 / 模型 / key + 清除）。
- **CLI / HTTP**：`quick ask`（HTTP 为 SSE 流；`--dry-run` 只算提示词）、`quick history`、`quick config`。
- **文档**：`B13-快速响应` 用户手册；`docs/llm-infrastructure.md`；`docs/field-notion-ux.md` 补 quick 小节。

### Changed

- 新键类型推断（`inferFieldType`）认识 quick 文档：`--set 翻译={schema:'nx-sk/quick@1',…}`
  自动登记成 `quick` 字段，而不是退化成一段 JSON 文本（与 grill 同一条）。

### 测试

- `tests/unit/quick.test.mjs`：模板渲染 / 值归一 / 历史截断 / 类型推断 / 字段行为。
- `tests/unit/llm.test.mjs`：分层（SDK 只许出现在适配器）、连接映射、错误分类、用例端口注入、无 key 不发请求。
- `tests/web-quick.mjs`：状态卡 → 两栏并排 → 流式 → 收进历史 → 刷新读回（进程内 mock OpenAI 兼容服务）。
- `tests/web-ide-shell.mjs`：侧栏收起按钮的 aria-label 已改（`收起为 icon 轨`），修掉陈旧选择器。

## [Unreleased] - 2026-12-13 Jev key 改明文设置项（任务 #104）

> 用户反馈（第 2 轮）：「可以明文呀，token 在 db 里可以明文呀，就像配置 token 在 json 里」。
> 任务 #102 把 key 搬进了设置表但存成密文对象，用户要的是**像配置文件一样的明文**。

### Changed

- **`settings.routeApiKey` 从密文对象改为明文字符串**：它就是一个普通设置项，
  和 `routeBackend` / `routeBaseUrl` / `routeModel` 并排；`setting get`、面板设置页、
  `/api/settings`、`/api/bootstrap` 都直接看得见值（设置表 = nx-sk 的配置文件）。
- 删掉 `secret` 设置项类型与整套密文摘要：`getSettings()` 不再返回 `secrets` 字段，
  `publicSettings()` 不再抹值，`renderSettings` / `renderSettingSet` 按普通设置项渲染。
- `route key get`（`GET /api/route/key/value`）不再按 transport 打码：key 本来就是明文，
  默认给原文，`--mask` 只是投屏/截图的显示选项。
- `KEY_STORAGE.label` 去掉「AES-256-GCM 密文」；`route key status` 仍给打码预览
  （`sk-1****cdef`）——那只是「确认是不是这把」，不是存储形态。

### 迁移（读时一次性，不留两份真相）

- 设置表里的**密文对象**（任务 #102）→ 解密 → 明文写回设置表。
- meta 表 `secret:routeApiKey`（任务 #96/#101）→ 解密 → 明文写进设置表 → 删旧行。
- 解不开（换过口令 / 删过密钥文件）仍抛 BLOCKED，不静默当作「没配」。
- 真实库已在验证中完成搬迁：值不变（解密前后一致），设置表那一行现在是字符串。

### 防错

- 含 `******` 的值一律拒绝写入（README 记录的「把打码值当成新值写回去」事故）：
  `setting set`、`route key set`、面板保存三条入口都拦。

### 文档 / 测试

- A11 手册重写「key 存在哪」：明文、设置表里一行、`setting get` 直接看得见、
  老数据读时转明文；A04 / SKILL / README 同步改口径。
- `tests/unit/route.test.mjs`：key 用例改为断言明文落盘、setting get 显示原文、
  bootstrap / settings 带值、老密文（对象 + meta 行）搬迁、打码值写回被拒。
- `tests/unit/jev-key-doc.test.mjs`：钉住手册讲「明文」，且设置页的 key 输入绑定
  `settings.routeApiKey`。
- `tests/unit/credential-split.test.mjs`：读者清单静态断言改为 `readRouteApiKey`。

## [Unreleased] - 2026-12-13 侧栏三色 token 化（任务 #35）

> 侧栏的背景 / 悬浮 / 选中不再借全局 token，三色以 RGB 原值入 token，全部经变量下发。

### Added

- `styles/tokens/` 目录：token 从单文件 `tokens.css` 拆成 `colors.css`（色彩）、
  `metrics.css`（密度 / 图标三档 / 圆角）、`effects.css`（阴影）、`sidebar.css`（侧栏三色），
  `index.css` 只做装配；`styles.css` 改引 `styles/tokens/index.css`，全站只认变量不认字面值。
- `sidebar.css` 三个侧栏专属 token：`--sb-bg`（249,248,247）、`--sb-hover`（225,219,216）、
  `--sb-selected`（239,236,234）。悬浮比选中深一档——悬浮表达「可点」，选中要长停留。

### Changed

- 侧栏全部状态色改走三色 token：`.sb` 底色、树行 / 工具行 / 检索行的 hover 与选中、
  拖入高亮、右缘拖拽线、侧栏内 ghost 按钮悬浮（覆盖 global 的 `--hover`）。
  面板其余区域的 `--hover` / `--soft` 不动。
- `ui-readability` 测试跟进：token 读取改为扫 `styles/tokens/` 目录、CSS 扫描递归进子目录，
  并把 `--mid` 的 AA 对比度底色清单扩到侧栏三色（侧栏行内的计数 / 图标也是次级灰）。

## [Unreleased] - 2026-12-13 Jev key 进设置表（密文），凭据分工钉清（任务 #102）

> 用户的疑问：`setting get` 里看不到 jev 的 token 与相关配置，「你配置到什么地方去了」。
> 答案原本是「key 存 meta 表，故意不进设置」——但那让 key 变成隐形配置。
> 现在按用户要求改成：**key 是设置表的正式一项 `routeApiKey`，值是密文**。

### Changed

- **Jev API key 从 meta 表搬进设置表**：`settings.routeApiKey` 这一行存在，
  `setting get` 里看得见（显示「已配置 + 打码预览」，如 `sk-1****cdef`），
  但值是 AES-256-GCM 密文对象——明文不进设置表、不进 `/api/bootstrap`、
  不进 `/api/settings`。旧位置（meta 表 `secret:routeApiKey`）在**读时一次性搬迁**，
  搬完删旧行（不留两份真相）。设置表的 `routeBackend` / `routeBaseUrl` / `routeModel` 不变。
- 设置项新增一种类型 `secret`（`settings/service.ts`）：`getSettings()` 把密文项抹成
  `null` 并另给 `secrets` 摘要；`updateSettings({set:{routeApiKey:'…'}})` 明文进、密文出，
  空串 = 清除；`renderSettings` / `renderSettingSet` 对密文项只输出状态，绝不回显值或密文对象。
- **新增 `nx-sk route key get`**（`GET /api/route/key/value`）：唯一会回显明文的口。
  CLI 默认给原文、`--mask` 打码；HTTP 出口（面板 / 代理）**只给打码值**——明文不通过网络回传。
- `route key status` 增加 `preview`（打码）与 `storage`（存在哪：设置表 `settings.routeApiKey`），
  回答「你配置到什么地方去了」。
- 面板「设置 → 按需求定位」：key 行显示打码预览与存放位置，新增「显示」按钮（拉到打码值）。
- `/api/bootstrap` 的 settings 改用 `publicSettings()`：密文项恒为 `null`，密文对象不下发。

### 口径（凭据分工）

- 条目里的「密钥」字段 / `key list|get|set` 清单：**给别的系统取用**的凭据仓库。
- Jev 的 API key：**nx-sk 自己**用的凭据，走设置表，不进密钥条目——导出密钥条目时不会带走它。

### 文档 / 测试

- A16 手册重写「key 存在哪」：设置表里一行、值是密文、看原文用 `route key get`；
  新增「密钥条目是给别的系统用的」小节。
- `tests/unit/route.test.mjs`：旧口径的断言（key 不在 settings）改写为新口径——
  那一行可见且是密文、明文不进 settings/status/bootstrap、`key get` 三种出口、
  旧 meta 位置读时搬迁。
- `tests/unit/jev-key-doc.test.mjs`：钉住手册不再出现旧说法，且讲清设置表 / 密文 /
  `route key get` / 凭据分工。

## [Unreleased] - 2026-12-13 action 层：装饰器声明 + 生成清单（任务 #100）

> 参考 nx-nx `server-cli-web` 模板与 nx-kv 的 action 层：一条 action = 一个类，
> `@action({...})` 把声明标在 `run` 上，`pnpm gen` 收进模块清单。**产出仍是 nx-sk
> 原有的 `Action` 形状**，registry / CLI / HTTP / help / 一致性测试全部无感。

### Added

- `src/runtime/container.ts`：泛型 IoC 容器（`Container<Deps>`）。依赖经
  `this.deps.get('settings')` 取，key 拼错编译期红；测试可换整个容器。
- `src/runtime/action-base.ts`：`ActionBase<Deps>` 基类 + `ActionClass` 构造签名。
- `src/runtime/action-decorator.ts`：`@action(decl)`（元数据挂方法函数，不碰
  `context.metadata`）、`bindActions(instance)`、`createActions(classes, container)`。
- `scripts/gen-actions.mjs`（`pnpm gen` / `pnpm gen:check`）：扫 `src/modules/<域>/actions/*.ts`
  里继承 `ActionBase` 的类，生成静态 import 的 `_manifest.generated.ts`；`--check` 只对账。
- `tests/unit/action-manifest.test.mjs`：清单新鲜度（改了 actions/ 忘跑 gen 即红）+ 装饰式
  action 形状与手写对象一致。

### Changed

- settings 模块迁到装饰式：`actions/setting-get.ts` / `setting-set.ts` 两个类 + 生成的清单；
  模块 `index.ts` 只留装配（`createActions(ACTIONS, settingsContainer)`）。行为不变
  （`setting get/set`、`GET/PATCH /api/settings` 全部照旧，动作总数 61 不变）。
- `devDependency` 加 `tsx@4.23.15`；`test:unit` 改为 `node --import tsx --test`。
  **为什么**：Node 原生类型剥离不支持装饰器（`@action` 直接 SyntaxError），
  「直接跑 .ts」的入口必须带 tsx；发布产物走 tsc emit，装饰器由 TS 降级，不需要 tsx。
- `.claude/skills/dev-nxsk/references/A02 / A03` 补上装饰式通道与 `pnpm gen` 流程。

### 未迁移

- 其余 7 个模块（entries / files / tree / system / route / skill / resources）仍是手写对象通道，
  行为不变；迁移是机械工作，留待后续按模块推进（两通道产出同一形状，可并存）。

## [Unreleased] - 2026-12-13 面板可读性：浅色字退役（任务 #99）

> 「所有浅色字都是如此」——解释 / 备注性质的浅色小字要么删、要么收进悬浮、要么变正文。
> 这一轮把全站口径统一成：**次级字色要读得清，解释文字不常驻。**

### Changed

- 设计 token：`--mid` 由 `#7d7a75`（白底 4.3:1）加深到 `#635f59`（白底 6.3:1、软底 6.0:1、
  悬浮底 5.4:1），10–12px 的次级文字全部达到 AA 正文对比度；antd 的 `colorTextSecondary` 同步。
- 退役「拿底色当字色」：`--soft-2`（#eeeceb，白底 1.2:1，等于隐形）与 `--line` 不再用于 `color`，
  只保留为分隔线 / 底色。涉及表格表头补注、文档空态、大纲空字段、占位符等 20 余处。
- 解释 / 备注文字收进新增的 `InfoDot`（`components/ui`，antd Tooltip 承载，悬浮或键盘聚焦看全文）：
  设置页 11 条说明、路由调试页顶部长说明、添加字段 / 编辑字段 / 分组 / 标签 / 附件导入弹窗、
  卡片板拖拽提示、字段历史计数说明、来源袋「图文同条」说明等。
- 字段标签旁的补注（`.fkey`）从 10px 隐形灰改成可读灰 + 省略号 + `title` 悬浮全文。
- 空态 / 计数 / 状态这类**必须常驻**的文字保留为可读次级灰（`--mid`），不再压低透明度
  （文档空态 .5 → .78，空引用 .55 → .8）。
- 快捷键库的 `--sl-color-text-mute` fallback 由 `#9ca3af` 加深到 `#6b7280`（全屏深色画布上的两处除外）。

### Added

- `tests/unit/ui-readability.test.mjs`：钉住 `--mid` 在三种底色上 ≥ 4.5:1、`color` 不许引用
  底色 / 分隔线 token、设置页说明必须走 `InfoDot`。

## [Unreleased] - 2026-12-12 字段身份收敛为哈希 key + 名称 + 评论（任务 #98）

> 一个字段只留两样东西：系统生成的全局唯一哈希 key，和用户起的名称。原来的
> 「显示名 / 字段 key / 描述 hint」三轨退役；hint 的内容变成块下评论（Notion 批注）。

### Changed

- `entry_fields`：字段行 `key` 改为 `f_<sha1(entry_id:旧key)[0:16]>`（跨条目唯一，用户不定义不改）；
  `label` 就是名称；容器行 key 保持结构标识（`g1` / `col1`）不哈希；`id` 迁移时一字不改。
- 读侧：`values` 仍按哈希 key 存；CLI 渲染 / 搜索命中 / 块渲染一律显示名称；块定位接受名称或 key
  （重名报歧义）；文档视图不显示字段名，只渲染值。
- 克隆条目重新派生目标 key，并重映射 `parent` / `spec.key` / source `mapped` / debug 定位符。

### Removed

- `entry_fields.hint` 列（内容迁入 `meta.comments`）；`spec` 里的 `hint` / `group` 键。
- 「标签名称 / 显示名 / 字段 key」并存的表单与说明。

### Added

- schema v16 迁移（`v16-apply.ts` / `v16.sql`）+ 独立脚本 `scripts/migrate-field-identity.mjs`
  （与迁移共用 `applyV16`，`--db` / `--dry-run`，事务内执行、升级前留快照）。
- 字段评论：`meta.comments`（原 hint），文档视图按 Notion 批注形态展示；CLI `entry comment add / list`。
- `docs/field-identity-v16.md`。

## [Unreleased] - 2026-12-12 按需求定位条目（任务 #96）

> 用一句自然语言需求在目录树里逐层判断，返回最接近的条目；判断依据是条目的
> 标题 + desc + tag。默认**关闭**，外发是可选能力。

### Added（entry route + Jev 决策模型）

- 新模块 `src/modules/route/`，action `entry route`（`GET /api/entries/route`）：
  分层束搜索——每层把当前分支的子条目 + `SELF`（就是当前这条）+ `NONE`（都不合适）
  作为一个 `choice` 问题，同一层的多个分支合并成一次请求；命中（概率 ≥ `--min-prob`）、
  叶子、预算耗尽都会产出带路径与逐层概率的候选。
- 三个后端（`routeBackend` 设置，默认 `off`）：
  - `heuristic`：本机关键词打分（中文 2 字滑窗 + ASCII 词），不联网；
  - `jev`：官方 `@typesafe-ai/sdk`（**动态 import**，不用 Jev 的人不加载），
    `baseURL` 可配（默认 `https://jevmodel.org`），显式 `compression: false`；
    失败（超时 / 402 / 401 / 429 / 形状错）自动降级到 heuristic 并在结果里标 `fallback`；
  - `off`：明确报错并提示怎么开，不静默降级。
- 外发边界：只发 **标题 + desc + tag**（外加子条目数）；不发字段 key/label、字段值、附件名。
  `--dry-run` 打印**真实会出站的那份 payload**（payload 只在 `prompt.ts` 生成，不会与实发漂移）。
- 扇出预筛：单节点子条目超过 18（= 20 选项 − SELF − NONE）时按词重叠取前 18，
  结果里如实标 `prefiltered.dropped`。
- 低置信提示：沿途有候选没写 desc 时标 `lowConfidence` 并列出 `missingDesc`。
- 设置新增 `routeBackend` / `routeBaseUrl` / `routeModel`。Jev 的 API key **加密存本机库**
  （`meta` 表，AES-256-GCM，与条目敏感字段同一个 vault 密钥）：`route key set` / `clear` / `status`，
  不进 settings、不进 `/api/bootstrap`、不在 CLI/面板回显；环境变量 `JEVMODEL_API_KEY` 优先于库里的值。
  设置页「按需求定位」新增密码框存 key（保存后立刻清空）。
- 面板新增隐藏调试页 `#/route`（`tab: false`，不进导航）：一句需求 + 后端切换 + 试运行，
  展示候选、路径、逐层概率与出站 payload 预览；设置页新增「按需求定位」区块。
- 新增 `assets/nx-sk/references/A16-按需求定位条目.md`（用户向手册）。

### Changed

- 束搜索不再「命中文件夹就停」：需求是先在这一层决策、进去再决策一次，所以达到停止条件的
  文件夹只作为**途经候选**保留并继续下钻，终点是叶子 / SELF / 预算耗尽。结果排序也改成
  「终点在前、途经在后」，避免文件夹的高累计概率压住真正的叶子答案。
- 面板 `VIEWS` 的 `nav.all` 现在包含 `tab: false` 的隐藏视图——否则深链 `#/route`
  会被静默解析回条目页（导航 `nav.tools` 仍只含可见 tab）。

### 验证

- `pnpm lint` 0 error；`pnpm typecheck` 通过；`pnpm build` 成功。
- `tests/unit/route.test.mjs` 17 条：路由遮蔽、默认关、外发边界、`--dry-run` 不发请求、
  402 只发一次、真 SDK 走本机 mock、降级、无 key 报错、扇出预筛、环安全、desc 缺失、
  heuristic 全不命中给 NONE、设置项、错误分类、**heuristic 路径不加载 SDK / jev 路径才加载**。
- 未对真实 jevmodel.org 发过请求（环境里没有 key）；SDK 行为全部对**本机 mock server** 验证。

## [Unreleased] - 2026-12-12 IDE 三栏外壳 + 字段自封闭（任务 #94）

> 任务里提到的「要不要换框架重做」**不做**：本轮只把现有外壳改成 IDE 形态，
> 框架（React + antd）不变。三件事：字段自封闭、功能列表 + 更多 + filter、左中右三栏。

### Added（IDE 三栏外壳）

- 条目页右侧新增**大纲栏**（左目录 / 中正文 / 右大纲）：属性区（完整度进度、呈现方式、标签、id）
  + 字段大纲（按结构树前序排列，容器缩进一档）+ 操作区（复制定位 / 变化历史）。
  点大纲一行 = 滚到对应块并聚焦；宽度可拖（200–380px，双击复位）、可折叠，
  两者都是视图偏好，落 `localStorage` 的 `nx-sk-rail-w` / `nx-sk-rail-collapsed`。
  拖宽按右栏自己的右边缘算（不是窗口宽），避免 `.cols` 内边距带来的 14px 偏移。
  窄屏（< 1100px）整条收起，切换按钮同时隐藏，不留死控件。
- 大纲用 `renderStructure`：文档模式里容器已被拍平，所以不会列出「点了不动的分组行」。
- 大纲支持**筛选**：字段搜索（保留命中项的祖先容器）+「只看空」开关（跳过内置资料袋——
  它是暂存区，不计完整度）。
- 大纲的「空」与服务端完整度**同一判据**：`isBlank` 下沉到 `shared/values.ts`，面板不再自己写
  `undefined/null/''/[]`（原先 debug 的 `{refs: []}` 会被大纲当成已填、完整度却算缺）。
- 点大纲里**已折叠分组**中的字段：先展开祖先再滚过去（原先正文没渲染它，点了没反应）。
- 「更多」菜单顶部新增**操作搜索框**（Notion 的 Search actions）：按名字/英文别名过滤动作，
  只影响显示、不影响点击；筛完只剩一条时不残留孤立分隔线。条目头与右栏共用同一份动作清单
  （`pages/entries/entryMenu.ts`）。打开菜单即聚焦搜索框（浮层在 portal 里，`autoFocus` 靠不住），
  不点输入框直接打字就能筛。
- 侧栏收起后的条目列表新增**筛选条**：标题/tag/说明搜索 + 状态 chips（全部 / 已填满 / 未填满 / 无标题），
  计数显示「命中 / 总数」。

### Changed（字段自封闭）

- 新增**字段能力表** `FIELD_CAPS`（`components/fields/index.ts`，`Record<FieldType, …>`）：
  能不能手动添加 / 空块能不能转 / 是否自带标题 / 列表是否显示计数 / 是否纯正文。
  `SELF_HEAD_TYPES` 改为从它派生，页面不再自己列 `['table','entrylist',…]` 这类类型清单。
  「添加字段」弹窗也按 `addable` 过滤（原先仍会列出内置资料袋，能再加一个 source 袋）；
  列表行的计数摘要走 `FIELD_LIST_COUNT` 注册表，列表页不再直接 import 某个字段目录的读函数。
- `DEFAULT_FIELD_TYPE` 收进 `shared/fields/types.ts`：页面 / 正文板 / 字段编辑器里散落的
  `'text'` 字面量全部改用它。
- 新增 `tests/unit/field-self-contained.test.mjs`（5 条）：字段类型目录互不 import、
  不反向依赖页面/壳/引擎、类型名只出现在注册表与字段目录、页面不得直接 import 字段目录实现、
  能力只有一份声明。已实测能红（临时插入 `'shortcut'` 字面量或列表页直接 import shortcut 即失败）。
- 条目页的纯派生（结构树 / 可渲染树 / 字段定义 / 类型清单）抽到
  `pages/entries/useEntryBoardDerived.ts`，页面本体回落到 800 行以内。

### 验证

- `pnpm lint` 0 error；`pnpm typecheck` 通过；`pnpm build` 成功；`pnpm test:unit` 265 pass。
- `pnpm test:smoke` 28 项全过；`pnpm test:web` 8 个套件全过（新增 `tests/web-ide-shell.mjs`，
  含文档模式无容器行、折叠分组子行先展开再跳、空引用文档算空、1100px 边界、菜单打开即聚焦）。
- 真机走查（1440×950 / 1000×800，Chrome）：右栏大纲 11 行、跳转聚焦、搜索「学校」剩 2 行、
  「只看空」剩 1 行、折叠后刷新仍收起、更多菜单搜「历史」剩 1 条且点击打开变化历史、控制台 0 error。

## [0.48.0] - 2026-12-12 分组改为范围线 + 虚线新建空组

### Changed（分组与新建组）

- 卡片模式的 group 改为**左侧浅色范围线**：不画头、不接落点、不可拖；悬浮竖线才浮出分组信息
  （标题 / 改名 / 折叠 / 展开 / 删除 / + 字段）。范围线只描述边界，不参与块级拖拽。
- 根上字段悬浮时左侧出现**虚线**，点击即新建空分组（标题默认「未命名」、双击可编辑），并弹出
  「选字段」窗：可搜索、可勾选，勾中的字段移入新组；**不勾就是空组**，不会把剩余字段整包收进去。
  弹窗排除组内已有字段，勾选移入不重排已有字段。
- 字段块头只留「字段名 + 一句描述」，不再显示 key；原始资料折叠条自带标题，壳头收成悬浮 chip，
  不再多占一行（原先那块 26px 空行让「原始资料」看起来像双重嵌套）。
- 原始资料的 ▸ 箭头改为真正的**就地展开 / 收起**只读清单，整条点击仍然打开资料袋；折叠在范围线
  模式下照常生效，分组菜单里有「折叠 / 展开」。

## [0.47.0] - 2026-12-09（任务 #86 / #89 / #90 / #91 · schema v15 / 文档视图 / artifact）

### Changed（条目文档视图 Notion 化）

- 文档视图改成 Notion page 结构：40px 页面标题（textarea，可换行）、弱化的条目说明、
  条目级标签 chips；正文限宽 760px，正文 16px / 1.66 行高，Markdown 标题/引用/代码/
  表格放大到阅读级。
- 字段按「正文 / 属性 / 小节」三类兼容：`text`、`textarea`、`md` 直接正文排版；`number`、
  `date`、`month`、`bool`、`select`、`tags`、`secret`、`source`、`shortcut`、`debug`、`grill`
  走「属性名 + 行内值」两列；`table`、`entrylist`、`file`、`artifact` 走「小节标题 + 整宽」。
- 标量属性新增文档态控件：secret 默认打码 + 眼睛显形；tags 显示为灰色 chips；
  select 显示为胶囊 + 原生下拉；bool 用单个 Notion 复选框。其余类型沿用原控件并补齐
  无边框、阅读级字号、行线与小节标题样式。
- 文件字段在文档里收成「添加附件 / 从附件库选」文字按钮；清单补「新建一行」；
  表格/清单提升到 14px、表头加深、补行分隔线。
- 快捷键字段在文档里不再展示「组」这层内部结构：所有组拍平为「说明 + 键位」chips，
  组名/组数/条数只在点开的详细面板里出现。
- 移动端：属性两列折叠为单列、文档左右留 16px、标题按内容换行，消除横向溢出。
- 样式单独落在 `src/web/frontend/styles/doc-view.css`（只作用于 `.board-doc` / `.entry-doc`），
  卡片视图保持原样。
- 验证：`pnpm run typecheck`、`pnpm run lint`（0 error）、`test:unit`（261）、
  7 个 web 套件全绿（doc / all-fields / grill / tree / sop / artifact / doc-group）。

### Added（任务 #91 · artifact 字段：AI 回答字段化）

- 新增顶层字段类型 `artifact`：一条 AI 回答以自描述 JSON 存储，主页只显示摘要卡，详情在既有 Peek 三态
  （side / center / fullpage）中打开；支持点击卡片、Esc / 遮罩 / × 关闭、焦点归还。
- 30 种 block renderer：heading / lead / text / callout / metrics / keyvalue / badges / checklist / progress /
  steps / timeline / table / barchart / linechart / donut / heatmap / compare / matrix / tabs / accordion /
  code / diff / quote / links / files / tree / kanban / swatches / gauge / divider；未知 type 降级为文本。
- 新增 `src/shared/fields/artifact/` 解析器与 `src/core/fields/artifact/` behavior，并接入 FIELD_TYPES /
  FIELD_TYPE_LABELS / FIELD_BEHAVIOR / FIELD_SEAL / FIELD_CONTROLS / DOC_CONTROLS。
- 交互：checklist 勾选随 artifact 值落盘；tabs / code / swatches / 列表操作均可在 Peek 内完成；
  点击成本目标：看结论/对比 0 次、勾选/切换/复制/关闭各 1 次。
- 文档：`docs/artifact-field-research.md`（框架/案例/点击成本/色彩约束）、`docs/field-notion-ux.md`
  第 18 节；README 与 doc-mode 字段数更新为 18。
- 验证：`tests/unit/artifact-field.test.mjs` + `tests/web-artifact.mjs`（空态→示例→保存→刷新→Peek→
  未知 type→删除）；`pnpm test` 全绿（unit 261 / web 6）。

### Changed（任务 #90 · 定位符点击直达）


- **debug 引用的定位符 = 入口，不再只是剪贴板文本**：点格子直接在面板里打开被引用位置——
  条目 locator 打开条目页；字段 locator 打开条目页并把对应块滚到视口、聚焦高亮；
  附件 locator 进附件中心并深链定位（`#/files?file=<id>`，目标卡片自动滚入并短暂高亮）。
  悬浮寄存框里的 locator 文本也可点，并新增「打开」按钮。
- **点击时重新解析**：每次点击都走一次 `resolve-batch`（坏链是 `ok:false`，不是 HTTP 404），
  失效引用 / 退役模板 locator 一律退回复制，不会在加载竞态里先跳到不存在的条目。
- **网络失败 ≠ 引用失效**：`resolveOne` 区分 `false`（明确 NOT_FOUND）与 `'error'`（请求失败）；
  后者保留上一轮结果、chip 标「解析失败」而不是 dead，点击只复制，dock 提供重试。
- **离页守卫**：侧栏 / 条目列表 / 工具页 tab / 新建条目 / 复制为新条目 / debug 的跨条目与附件
  跳转统一走 `requestNavigate`；有未保存草稿时先弹「保存并打开 / 取消」，栏内字段定位符
  （目标就是本条目）不触发。`save()` 返回是否成功（失败时由 guard 显示 toast 并返回 undefined），
  失败不跳转、草稿留在原页。浏览器地址栏 / 后退属于浏览器原生导航，本轮不拦截。空标题目标
  chip 退回「（无标题）」。当前 tab / 当前条目短路，不会弹无意义守卫。
- 格子改为主体 `<button>` + 兄弟 × 按钮（不再 button 套 button），Enter/Space 只触发主体、
  × 的键盘删除不再冒泡去打开；补 `:focus-visible` 轮廓。doc 模式下 debug / grill 的 chip
  也遵守无边框（hover/focus 才浮出轮廓），与「doc 像正文」的约束一致；数字/日期/月份/单选
  等 inline 控件按内容宽、不被拉成一整行；grill 标签恰好是 key 时退回「对齐确认」；
  debug 的「引用资源」按钮在 doc 下用 ghost，避免高饱和色块打断正文。
- Playwright 回归扩展：新建被引用条目、debug 引用指向它，真实点击 `.dbg-chip` 后断言 URL 与标题
  都切到目标条目；字段 locator 断言焦点落到对应块；寄存框 locator 文本也能点开；附件 locator
  深链并定位卡片；跨条目脏草稿弹守卫（取消不跳、保存后跳且值落库、PATCH 500 时留在原页）；
  失效引用点击不导航（含**延迟 resolve 未完成就点击**的竞态）、× 的 Enter 只删除引用、
  网络 aborted 时不标 dead；空标题引用显示「（无标题）」。另加空值条目（只有 17 种字段结构、
  没有任何值）在 doc/card 两种模式下不得出现 `undefined` / `null` 字面量，以及真实 UI
  「＋ 添加字段 → 改值 → 保存」路径。
- **修复「放弃改动」实际没放弃**：旧实现调用 `load(id)` 的 preserve 分支，会把未保存草稿
  原样保留；现在把草稿重置为服务端当前值并清掉自动保存定时器。Playwright 断言放弃后输入框
  回到服务端值。
- web 测试统一用内核分配的空闲端口（`tests/helpers.mjs#freePort`），不再撞上残留服务。
- 新增 [`docs/field-notion-ux.md`](./docs/field-notion-ux.md)：17 种字段各自的真实场景、**「如果在
  Notion 当中存在，应该的用户体验形态是……」** 对照，以及 nx-sk 两种模式下的形态与适配理由。

### Changed（任务 #89 · 新建即草稿 + 全字段 CRUD 走查 + 克制配色）

- **新建条目 = 一键空标题草稿**：点击「新建条目」直接落一条空标题 draft 并打开，标题输入框失焦即
  自动保存；不再先弹窗问名字/模板。默认呈现方式读设置 `defaultViewMode`（card / doc），
  条目里随时可切换。复制结构走条目「更多 → 复制为新条目（只抄结构）」。
- **修复 doc 模式空值渲染 `undefined`**：`DocFieldControl` 与卡片模式同一口径，先把
  null/undefined 归一成空串，再交给字段控件。
- **配色去饱和**：强调色 `#2563eb → #4b6b8a`（含 antd colorPrimary/Info），贴近 Notion 的克制观感。
- **复杂字段可直接 block-add 配置**：`entry block-add` 支持 `--options/--columns/--fields/--maxRows`，
  新建 select/table/entrylist 不再是缺配置的空壳。
- **全字段 Playwright 回归**：新增 `tests/web-all-fields.mjs`——一条条目用上全部 17 个 FIELD_TYPE，
  跑 create/read/update/delete、card/doc 切换、空标题草稿、标题失焦保存，并断言 doc 正文不出现
  `undefined`、强调色不再是高饱和蓝。

### Changed（任务 #86 · 删除条目模板概念，schema v15，破坏性）

- **条目模板整体退役**：`templates` / `template_fields` 表、`entries.template_id`、
  `entry_fields.template_field_id`、`/api/templates/*`、`template *` CLI、模板页/选择器/
  「存为模板」全部删除。条目自包含：结构与值都在 `entry_fields` / `field_data`。
- **数据保留**：v15 把每个非空白模板转成一个条目（同样的结构树、值为空、标题/说明/tag 保留，
  模板行的 `sensitive` 并进 spec），跳过 `__blank__`；优先复用 v7 为模板建的同名 root folder
  条目，避免重复标题与污染用户移动后的目录。已有条目的结构与值除该 folder 外一行不动。
  转换后可 `entry add --from <条目>` 复制结构。
- **入口改为条目优先**：规范深链 `#/entries?entry=<id>`，旧 `#/<模板>?entry=` 自动归一；
  新建条目 = 空白或从现有条目复制结构。
- **删除的能力**：模板级 ZIP 导出/导入与 transfer 模块整块删除（用户裁决「大胆删」）；
  一批（约 35 个）依赖模板模块/种子模板的旧单测删除，覆盖缺口见任务报告。
- 迁移：新增 `tests/unit/db-v15.test.mjs`；`pnpm test` 全绿（unit / 28 冒烟 / 4 套 web）。

### Added（任务 #86 · 条目文档模式，schema v14）

- **每条条目可选两种呈现方式**：`entries.view_mode`（card 卡片块 / doc 整页文档），
  旧条目默认 card，行为零变化。新建条目弹窗里直接选择，条目头「更多」里可随时切换。
- **doc 模式（Notion 式）**：一个条目 = 一篇文档——不显示字段名 / key / 填写提示，
  块之间没有常驻边框；左侧「+ / 把手 / 菜单」只在 hover 时浮出，底部「添加块」/ Enter
  续一个 **text 文本块**（Shift+Enter 软换行；写入同一条结构树，和卡片模式共用拖拽 / 排序 / 值）。
- 条目头在 doc 模式下收敛：标题放大、说明去框、完整度等小字提示退场。
- 复杂字段的 doc 适配：md 工具栏/图片库隐藏、图片按 380px 文档内预览；file 引用行、
  table / entrylist / shortcut 外层去边框（内部数据线保留）；每个字段类型的适配见
  `docs/doc-mode.md`。实现上每个 `FIELD_TYPE` 一个独立 `doc.ts` 组件，
  由 `fields/doc.ts` 的 `Record<FieldType, Control>` 分发（单向依赖，漏适配 tsc/单测报红）。
- 回归：新增 `tests/web-doc.mjs`（无字段名 / 无边框 / hover 把手 / 添加块 / 切回卡片）。

### Changed（任务 #85 · 条目模板页只列条目模板）

- 「条目模板」页去掉「模板 → 条目」的展开树：这里只列模板本身（新建 / 改名 / 编辑字段与结构 /
  导入 / 拖拽排序 / 删除模板）。某个模板下实际有哪些条目属于内容，在左侧目录树里看。
- 同步去掉条目级勾选、批量删条目、按条目搜索、「展开/收起全部」；批量删除只剩
  「删模板（条目不随模板删，回落到空白模板）」。后端 `GET /api/templates/tree` 不变。
- 回归：`tests/web-sop.mjs` 断言模板页没有条目行与展开箭头。

### Fixed（任务 #84 · peek 侧边栏分栏拖拽不跟手）

- `FlexPeekShell` 的 flexlayout 开启 `realtimeResize`：拖 side peek 的左分栏线时面板
  实时跟随指针；原先默认只画一条 outline、松手才落位，观感就是「拖了不动」。
- 回归：`tests/web-tree.mjs` 增加一条「还没松手宽度就已变化」的断言。

### Changed（任务 #83 · 旧 group 模型收尾：删除 shared/fields/structure.ts）

- **删除最后一个旧模型文件** `src/shared/fields/structure.ts`（`isGroupDef` / `structureOf` /
  `boardGroupsOf` / `normalizeStructure` / `FLAT_SECTION_ID`）。运行时只认结构树
  （`kind / parent / sort` + `normalizeDefTree`）；`freeGroupKey` 移入 `src/shared/defTree.ts`
  （v6 迁移与模板种子共用）。
- `core/render.ts` 的字段过滤只认 `isContainerDef`；`core/store.ts` 读侧不再兜底旧容器
  （旧模型合成的容器已在 v12/v13 迁移里解散）。
- 测试：`normalizeStructure` 的用例改为 `normalizeDefTree`；`field-structure` 的 gone 清单
  登记该文件；db-v12 / db-v13 的真实库副本回填对照与幂等测试保持全绿。

### Changed（任务 #81 · 模板编辑器按树渲染 + 网格版式退役，破坏性）

- **模板编辑器按结构树渲染**：面板 = 顶层容器行，行 = 全部后代（嵌套容器行带「容器」徽标
  与缩进，可改标题 / 删除 / 整行拖动）；拖拽一次 = 一次整份 `fields` PATCH（树形状）。
  字段行的「所属分组」下拉改为容器清单；「未归组」区收 parent 为空的叶子。
- **读侧投影退役**：`getTemplate` 的 `fieldList` 就是结构树（kind/parent/sort/props），
  不再有派生 `group`/`keys`；`groupList`/`groupIndex`/台账 `groups` 直读容器行。
  CLI `template get` 按容器分组打印。
- **网格版式（块布局）全退役**：`shared/blockLayout.ts` 与 `shared/entryExt.ts` 删除；
  `template --layout/--clear-layout`、`entry update --layout/--clear-layout`、
  `entries.ext` 列读写退役。正文编排的唯一真相是结构树（容器 props + parent/sort）。
  `templates.layout` 列保留、恒写 null。
- **写前归一**：`writeStore` 事务开头把所有模板字典收成规范树——种子/导入的 legacy
  「group + keys」不会再把容器物化成普通字段行。
- 旧模型清理（#83）：`shared/fields/structure.ts` 已删除，迁移层与读侧不再引用它。

### Changed（任务 #80 · 模板字典结构树，schema v13，破坏性）

- **模板字典也换成结构树**：`template_fields` 加 `kind / parent`（`sort` 改作兄弟序）。
  v13 迁移把 `type='group'` 的组字段折成 `kind='container'` 的容器行（成员归属按旧 keys
  落 parent，嵌套组递归），断言字段数不变 / parent 存在 / 无环，幂等。
- **group 不再是字段类型**：`FIELD_TYPES` 删除 `group`；`src/core/fields/group/` 与
  `src/web/frontend/components/fields/group/` 删除。模板里不再能声明 `type:'group'` 的字段；
  容器行（`kind='container'`）不是字段类型，只是结构树里「有子节点的行」。
- 新归一入口 `normalizeDefTree`（`src/shared/defTree.ts`）：历史「group + keys」「字段带
  group 属性」的字典在这层折一次成树；运行时不再认旧形状。
- **读侧兼容**：模板 `get` / `dump` / 台账仍下发 `groups` 与字段上的 `group`（经
  `projectedFields` 只读投影）；面板与 CLI 的读法不变。`--groups` 更新仍可用（改容器
  标题与顺序，成员归属不动）。
- 模板侧尚未收尾（#81）：编辑器按树渲染后删 `projectedFields`、`shared/fields/structure.ts`、
  `blockLayout.ts`、`entryExt.ts` 的兼容层。

### Changed（任务 #76–#78 · 条目结构树，schema v12，破坏性）

- **条目正文换成结构树**：`entry_fields` 加 `kind / parent / sort`（v12 迁移会回填并断言
  字段一个不少 / parent 存在 / 无环，幂等）。归属是孩子自己的 `parent`，顺序就是 `sort`；
  `kind='container'` 的行没有值，`props` 带 `layout`（stack/row）、`title`、`collapsed`、`ratios`。
- **CLI/HTTP 破坏性变化**：`entry field-move` → `entry block-move`（`entry move` 已被「移动条目」占用，
  块移动的动词是 `block-move`；旧名 `field-move` 在本版退役）。`--to` 的取值从「组 key」
  变成「容器 key / root」。新增 `entry block-add / block-set / block-remove / block-restore`。
- **面板**：正文板按结构树渲染（一个块壳 + stack/row 两种容器布局 + 比例拽线 + 四方向落点 +
  键盘编排 + 四象限预设），`react-grid-layout`、`blockBoard/grid.tsx`、`GroupShell`、
  `shared/boardTree.ts` 退役。拖一次 = 一次 `block-move`，不再有版式 JSON 与防抖保存。
- **读兼容**：`entry get` / `template dump` 下发 `structure`（树 + depth）；`groups` /
  `entryFields` 仍按旧形状投影，旧的读取方不用改。
- **导出包**：`entries[].structure` 随包往返（条目自己的容器、并列、顺序不再丢）。
- **仍未做**：模板字典还是旧的 group 扁平种子（`type:'group'` + `keys`），`shared/fields/structure.ts`、
  `blockLayout.ts`、`entryExt.ts` 的 layout/order 仍在服务模板侧；模板种子树与 group 类型退役
  需要一次 v13 迁移，已单独排队。

### Changed（任务 #73 · UI 模块化与拖拽引擎：设计先行 → 统一载荷协议 → 面板成为组件）

- **先设计，再实现**：新增 `docs/ui-modular-drag.md` —— 三层架构（L2 拖拽载荷协议 /
  L1 拖拽引擎 / L0 组件层）、关键约定、**模块化契约表**、**拖拽关系矩阵**、
  证明手段与风险对策。参考仓库已入库并有主篇：blocknote（块 = 数据契约 + 渲染实现）、
  dnd-kit（实体注册表 + 传感器 + 碰撞打分）。
- **统一拖拽引擎** `src/web/frontend/dnd/`：`payload.ts`（载荷协议 + 接受条件）+
  `context.tsx`（`DragProvider` / `useDraggable` / `useDroppable`）。
  形状借鉴 dnd-kit（handle 与元素分离、data 载荷、accept 过滤），但**不引依赖**：
  正文板已用 react-grid-layout 做网格，再叠一套 DnD 库会有两套坐标系打架。
- **载荷协议**：拖起的东西自带「谁、从哪来、是什么类型」——`{kind:'field', key, type, from}`
  / `{kind:'group', id, index}`；落点的接受条件可以是静态条件，**也可以是函数**
  （「只接来自别处的」——同组移动归插入排序管，不重复触发跨组移动）。
- **面板成为真正的组件**：`Panel` 自己声明「可拖（把手 = 标题行）+ 可接（字段块 / 另一个面板）」，
  平铺区只接字段块；面板顺序的换序也走同一套载荷（`kind:'group'`），
  旧的板级手写拖拽状态（boardDrag）整体退役。
- **拖拽行为与字段类型无关**：载荷带字段类型，落点据此判断——text / md / number /
  grill / table 的拖拽关系一致（这是「模块化」的可观察结果）。
- **一个真 bug 被顺手修掉**：引擎的载荷改放 ref（同步可读），`dragstart` 不再触发
  React 重渲染——原先那一拍 setState 会换掉正在被拖的 DOM 节点，把原生拖拽打断。
- 验证：新增 `tests/unit/dnd-payload.test.mjs`（5 条载荷/接受条件断言）、
  `tests/web-sop.mjs` 增补「拖出分组」用例；单测 / 冒烟 / 真 Chrome 全绿。
- **已知覆盖缺口**：「从正文向上拖回组」与「拖面板标题行换面板顺序」这两条**向上拖**的路径
  没有浏览器自动化覆盖——playwright 的 dragTo 是瞬移，向上拖需要页面滚动，拖拽会断
  （工装限制，不是应用行为）；协议本身由单元测试钉住，向下拖的真浏览器路径已覆盖。

### Added（任务 #72 · 组是可选的 UI 容器：「未分组」这个概念没有了）

- **组不再是字段的必要归属**：字段默认**平铺在正文里**（平铺区，版式与顺序的归档桶 `__flat__`），
  没有组才是正常布局；`group` 只是「把几个字段括进一个带标题的容器」的可选 UI。
  - `normalizeStructure` 不再合成「未分组」根组（`ensureRoot` 参数整个去掉），
    老库里那个根组（key=`root`、label=`未分组`）读一次即解散（`dissolveLegacyContainers`）；
  - 条目自身结构行里的旧容器行在读侧过滤掉（`entryStructures`）；
  - 「未归组」伪面板换成**没有标题行的平铺区**（`.panel.panel-flat`）：不折叠、不换序，
    字段直接铺在上面；拖出分组 = 拖到正文（投放区文案从「未归组」改成「放回正文」）。
- **「原始资料」袋不再占组**：`sourceGroup` 容器拆掉，袋子自己就是一块 UI
  （底部折叠条 → 右侧抽屉）；`ensureSourceBuiltin` 只保证袋子在、不在任何组的 keys 里。
- **面板与 API 的口径跟着变**：条目的 `groups` 只含**声明的组**（平铺区不是组，
  面板自己从「没有 group 的字段」推出它）；字段的 `group` 属性无组时为空。
  版式/顺序的平铺桶从 `__ungrouped__` 改名 `__flat__`（读时兼容旧桶名）。
- **模板编辑器按归属分派**（不再按「组字段后面紧跟的字段」猜成员——尾部无组字段会被误吞进
  最后一个组）；那一区的标题改成「未归入任何分组」，并说明那就是它的正常位置。
- **CLI 整体替换 `--fields` 不再兜底**：没写 `group` 的字段保持无组
  （原先会被塞进第一个组，等于把「原始资料」袋这类平铺字段莫名钻回某个组）。
- 文档同步：`docs/field-architecture.md`（概念地图补「平铺区」、§2 视图侧改写、
  §7 改成「内置字段与不是字段的东西」、Peek 三视补「主页面只呈现、操作在 peek」）、
  `assets/nx-sk/references/B01`（组不是上级、没有组才是正常布局）、`B04`（布局一节）、
  `assets/nx-sk/SKILL.md`（字段速查与不变量）。
- 验证：单测 508 全绿、冒烟 149 项、真 Chrome `test:web` 2/2、
  eslint 0 error、`tsc -b` 干净、build 通过。

## [0.46.0] - 2026-11-29（任务 #69 / #70 / #67 · schema v11）

### Added（任务 #70 · 默认工作区条目：Web 置顶条 + 两处设置入口）

- **头部置顶条（PinBar）**：设了默认条目后，内容区顶部常驻一条「默认条目 · 子条目」
  （按 `entryScopeLimit` 截断，默认 5；超出提示「还有 N 条未置顶」）。点标题直接定位，
  右侧一键「取消置顶」（清空 `settings.defaultEntry`）。数据来自 `/api/status`——与
  `nx-sk status` 同一份上下文，面板与 CLI 不会各说各话。
- **侧栏右键**：条目行右键新增「设为默认条目（置顶）/ 取消默认条目（取消置顶）」。
- **条目页「更多条目操作」**：菜单里同样接上设为 / 取消默认条目。
- 设置页原有 `defaultEntry` 下拉与 `entryScopeLimit`（1–50，默认 5）保持不变——
  后端 `status` / 默认条目解析 / desc 回传在 #63 已就绪，本次只补 Web 面。

### Changed（任务 #69 · 版式与排序 = entries.ext 列，字段可拖进/拖出分组）

- **布局不再是字段**：`ext` 从「条目模板自带的系统字段」改为 **`entries.ext` 列**（schema v11）。
  与 v10 的 `description` 同一条纪律——它是「这一条怎么显示」的元数据，不属于任何分组、
  不参与完整度、也不在字段类型清单里（`FIELD_TYPES` 19 → 18）。
  迁移（v11-apply）把已有 ext 字段值搬进列、删掉 ext/extGroup 结构行与模板字典行；
  真实库副本已验证搬迁。读侧统一：`entry get --json` 的 `ext` / `layout` 直接来自列；
  `values.ext` 退役。
- **字段可拖进/拖出分组**：正文板把一块拖到别的分组面板 = 改**这一条**的组字段 `keys`
  （写时复制；模板与同模板其他条目不动），拖到「未归组」虚线投放区 = 移出所有分组
  （该面板在有未归组字段时显示）。表单视图的字段标签行同样可拖。拖完布局与顺序
  （`entries.ext` 的 `layout` / `order.groups`）自动重算落库。
  新增 `entry.field-move`（CLI `entry field-move <条目> --key <字段> --to <组key|"">`，
  HTTP `POST /api/entries/:id/field-move`）。
- **页面按条目级分组渲染**：条目页现在是「单读一条」拿分组/结构（dump 只有模板视角），
  「未归组」伪面板与条目级移组结果才会即时可见。

### Fixed（任务 #67 · 图标描边 + 侧栏右键删除）

- **图标不再糊成黑块**：`asset/icon` 的根 `<svg>` 补 `fill="none"`——SVG 默认 fill 是黑色，
  未显式声明的路径整块填黑（条目「更多条目操作」里复制/历史/保存等图标失效的根因）；
  实心部分各自声明 `fill="currentColor"`，全站图标同时恢复。
- **侧栏右键新增「删除条目」**（危险项，带分隔线）：确认后删除整棵子树（文件夹语义），
  弹窗写明「不可恢复、需留底先导出」；删的是当前选中条目时自动退回列表。

## [0.45.0] - 2026-11-29（任务 #63 / #2 / #3 / #5 / #8 / #9 · 安全整改）

**条目 `desc` 与 `nx-sk status`：默认条目上下文一条命令交付（Schema v10）。**

### Fixed（任务 #68 · 组内字段在表单视图里也能拖拽排序）

- **表单视图补齐拖拽排序**：单列流式视图里字段标签行就是把手（按住拖到别的字段上/下缘
  即插到它前/后），插线指示落点；顺序写进**这一条**的 `ext`（与块布局同一条保存链），
  切回块布局顺序不变。
- **两种视图共用一份顺序**：条目页的字段顺序统一按 `ext.order.groups[分组key]` 排
  （`orderFieldsByGroup` 纯函数收口）——此前表单视图只按字段字典原序排，块布局里
  拖出来的顺序在表单视图里看不出来。
- `ext` 的人读摘要补「按 N 个分组映射」：`order.groups` 是分组字段 key → 组内顺序的
  显式映射（就是「layout 和 group 字段的对应关系」），不再是只有坐标可反推。
- 回归网：单测补 `orderFieldsByGroup`（含脏表/空表/不改输入），web SOP 新增
  「表单视图拖字段标签行换序 → ext 落库 → 切回块布局首块一致」一步。

### Changed（任务 #66 · 工程结构：一个字段类型 = 三层同名目录）

- **目录重排（56 个文件搬迁）**：一个字段类型的实现现在只在**三个同名目录**里，
  目录名永远等于 `FIELD_TYPES` 的成员：
  - `src/shared/fields/<type>/` —— 零依赖的类型规格与纯函数（可选）；
  - `src/core/fields/<type>/index.ts` —— 服务端行为（导出 `behavior`），需要封装时加 `seal.ts`；
  - `src/web/frontend/components/fields/<type>/` —— 面板控件 + **它自己的**面板/库。

  具体搬迁：`core/fields/behaviors/<type>.ts` → `core/fields/<type>/index.ts`；
  `core/fields/seal/<type>.ts` → `core/fields/<type>/seal.ts`（注册表上移为 `core/fields/seal.ts`，
  共用零件 `seal-common.ts`）；`shared/table*` → `shared/fields/table/`；
  `shared/{grill,shortcut,entryExt}.ts` → `shared/fields/{grill,shortcut,ext}/`；
  `core/{source,mdimages}.ts` → `core/fields/{source/normalize,md/images}.ts`；
  `core/fields/{source-bag,ext-field}.ts` → `core/fields/{source,ext}/builtin.ts`；
  `web/util/md{Inline,Smart,Source}.ts` → `shared/fields/md/{inline,smart,source}.ts`；
  `fields/{grillPanel,shortcutLibrary}` → `fields/grill/panel`、`fields/shortcut/library`；
  `fields/autoTextarea` → `components/ui/autoTextarea.tsx`（跨字段共享零件，不是类型）。
- **导出名统一**：19 个类型目录的服务端面孔一律叫 `behavior`（封装叫 `seal`），
  注册表用 `import { behavior as <type>Behavior }` 保持表可读——不再是 `textBehavior` / `sealEntryList` 各叫各的。
- **结构一致性测试**（`tests/unit/field-structure.test.mjs`，7 条）：每个类型三层位置齐全、
  `fields/` 顶层只允许类型目录 + 白名单注册表文件、旧路径不许长回来、shared 层零 Node 依赖、
  目录导出的 `behavior` 就是注册表里那一项、`seal.ts` 与 `FIELD_SEAL` 一一对应、字段控件不许 import core。
- **新增工程文档** `docs/field-architecture.md`：概念构成与命名（栏目/条目/台账/结构行/值行/分组/版式/
  系统字段/资料袋/定位符）、三层目录约定与文件命名、依赖方向、注册表与 8 个钩子、
  「隔离三视面板」（`side` / `center` / `fullpage`，使用者：grill / shortcut / source）、
  加类型的 8 步清单、旧路径→新路径对照表。`docs/design-intent.md` §3.1/§3.1.1/§3.3 同步新路径。
- 验证：单测 502 全绿（新增 7 条结构断言）、lint 0 error、`tsc -b` 干净、build 通过、
  冒烟 149 项、真 Chrome `test:web` 2/2 全绿。

### Added（任务 #65 · 条目级 ext 字段：版式与排序落库）

- **每个条目模板自带一个 `ext` 字段（系统字段）**，每条条目各持一份值：
  值 = 这一条自己的**版式与字段顺序** `{v, layout?, order?}`，落在 `field_data` 里（进库、可导出）。
  写时复制模型照旧：模板声明字段、条目存自己的值——与「原始资料」袋同一条内置规则
  （`ensureExtBuiltin`，非空白模板都补，空白模板不补）。
- **版式从「条目模板共享」改成「每条自有」**：面板正文板拖块改的是**这一条**的版式
  （`PATCH /api/entries/:ref {layout}`），同模板的另一条不受影响；条目模板的版式退回
  「默认编排」的角色（新建条目时的起点）。这补上了 B04 里早就写着、此前没落到实处的约定
  （「改布局不会影响别的条目」「已有条目有自己的版式」）。
- **命令行同一条入口**：`nx-sk entry update <条目> --layout @layout.json` 写这一条的版式，
  `--clear-layout` 清回默认编排；读它 `entry get <条目> --json` → `values.ext`（另给 `ext` 快捷出口）。
- **顺序也落盘**：版式说「块在哪」，`order` 说「谁在前」（面板顺序 + 每个分组内部的顺序），
  两者同源——顺序由版式推出来，所以窄屏折行时坐标变了、顺序不变，读的人不必从坐标反推。
- **ext 是系统字段**：面板不渲染它（不占块）、不进完整度（既不欠「未填」，也不算「主动不填」）、
  不进 `groupsForLayout`（版式里不留空面板）；坏形状（手搓的脏 JSON）在写入路径当场报错，不悄悄存进去。
- 新字段类型走完整注册表链路：`FIELD_TYPES` / `FIELD_BEHAVIOR` / `FIELD_SEAL` / `FIELD_CONTROLS`
  四处齐备（`src/shared/fields/ext/` 是文档形状与归一的唯一声明）。
- 验证：单测 +8 组（ext 落库、隔离、清除、行为体、归一），冒烟 +5 项（HTTP 写/读/隔离/清除），
  真 Chrome 拖块用例改为验证「拖块写这一条、模板那份不动」；lint / typecheck / build / smoke / test:web 全绿。

### Security（个人信息不入库 · git 历史重写）

- **论文模板不再携带个人身份信息**：`assets/nx-sk/templates/毕业论文模板-设计开发类.docx` 原先由
  `make_thesis_template.py` 把真实姓名 / 学号 / 导师 / 论文题目 / 届别**硬编码**填进去，随模板一起入库。
  现在生成器的身份字段一律是 `{{student}}` / `{{studentId}}` / `{{advisor}}` / `{{advisorEn}}` /
  `{{title}}` / `{{titleEn}}` / `{{year}}` 占位符，随包入库的是**空白模板**；
  需要填好的版本用 `--student / --student-id / --advisor / --title / --title-en / --year ...` 覆盖生成，
  且必须用 `--out` 写到**仓库之外**。
- **.gitignore 补齐子目录**：原先 `/*.docx` 只挡项目根，`assets/` 等子目录下的个人版
  docx / xlsx / pptx 会被 `git add .` 带进去；现在 `*.docx` / `*.xlsx` / `*.pptx` 全局挡，
  并显式放行仓库自带的那份空白模板；另按文件名挡 `*身份证*` / `*证件*` / `*简历*` / `*人像面*` /
  `*学位证*` / `*毕业照*`（改扩展名也挡）。
- **示例文件名去标识化**：CHANGELOG 里 `身份证人像面-<真名>` 改为 `身份证人像面-示例`；
  论文题目示例换成通用题目（字数同为 27，示例结论不变）。
- **历史重写**：上述个人信息在旧提交里也出现过。已用 `git filter-repo` 重写**全部分支 + 全部标签**的历史：
  旧 docx 二进制整体换成空白版，文本里的姓名 / 学号 / 导师 / 题目 / 届别换成占位符，
  提交信息与作者/标签者姓名、邮箱一并去标识化；随后 `gc --prune=now` 清掉本地旧对象并强制推送。
  远端旧 SHA 仍可能被 GitHub 缓存，需另行请平台清理。

### Changed（任务 #8 · 字段控件图标化落地）

- **图标系统收口 `frontend/asset/icon`**：全站唯一 SVG 图标出口（`Icon` 组件 + 17 颗线性图标），
  「一个功能一个图标」登记表写进模块头注释（添加/删除/下载/复制/编辑/确认/保存/预览/贴图/上传/
  检索/菜单/peek 三态/新窗口/视图），同功能禁止第二颗图标；peek 的 6 颗内联 SVG 全部收编。
- **图标尺寸 token 化**：`tokens.css` 新增 `--icon-sm/md/lg` 三档，`Icon` 组件与 `.icon-btn`/
  `.tf-mini`/`.dbg-chip-x` 等图标键一律取 token 尺寸——统一调整图标大小只改 tokens.css。
- **字段控件交互图标化 + 减语**（entrylist / table / file / md / source / secret / tags /
  grillPanel / debug）：行删 `×`、加行/加列 `＋`、列行菜单 `⋮`、上传、下载、复制路径、
  编辑/预览/完成、保存进度、引用检索等文字/字形按钮全部换成图标按钮（title + aria-label 保留语义）；
  md 语法提示、只读预览括注、图库操作提示、source 拖拽说明、secret/tags 长占位等说明语压缩或删除。
  peek/清单/表格拖拽功能经 `test:web` 真 Chrome 全 SOP 用例（含拖块换序）验证无损。

### Changed（任务 #2 / #3 · 前端优化）
- **前端目录重组**（`src/web/frontend/`，57 个文件搬移、156 处 import 同步改写）：
  - 页面：`modules/<域>/view.tsx` → `pages/<域>/index.tsx`（entries / templates / export / files / settings）；
  - 组件：`components/<组件>.tsx` → `components/<组件>/index.tsx`，字段控件同样目录化（`components/fields/<名>/index.tsx`）；
  - 路由：`registry.ts`（VIEWS 登记）与 `activeView.ts` 收进 `route/`；
  - 工具：`listSort / mdInline / mdSmart / mdSource / entryRef` 收进 `util/`；
  - 单测与 consistency 断言（VIEWS ↔ pages 对账、字面量 import 检查）同步更新；React 侧零行为变化。
- **文案减负（以操作优先）**：块板常驻操作提示行删除（说明收进「⋯」悬浮）、清单/附件/侧栏空态与说明缩短、
  md / source / secret / grill 的长占位符压缩为短操作语；完整帮助仍以 `title` 悬浮提供，零功能变化。

- **样式分层（第 2 轮验收反馈）**：单文件 styles.css（2099 行）拆为三层，
  `styles/tokens.css`（变量定义，51 行）→ `styles/global.css`（reset + 元素默认 + 全站通用原语 .btn/.tag/.tab/.card/.row/表单矩阵/弹窗，247 行）→
  `styles.css`（组件与页面样式入口，@import 两个下层，Vite 按序内联，main.tsx 不变）。
  顺手修三处：`var(--strong)` 三处悬空引用收编为 token（原回退继承色，口径对齐全站 hover 前景 --ink）、
  `.drop-mask` 整块重复定义删一份、`.board-tip` 死代码删除。
  选择器集合对账：除刻意删除的三处外与旧版一一对应，构建产物三层齐备。

- **更多菜单全站统一（任务 #9）**：「⋯ 更多」按钮与下拉菜单收口为 `MoreMenu` 组件，条目头同款
  antd Dropdown 样式跟随条目；低频操作入口全站一处实现。
- **拖拽表达去图标化（任务 #5）**：全站移除拖拽把手图标，可拖性统一由 `cursor` 表达。

### Added（任务 #63 · 默认条目 + `nx-sk status`）

**把「当前在操作哪条」变成一条命令的交付。**

- **新增 `nx-sk status [--limit N]`**（`GET /api/status`）：返回默认条目、它的祖先链、以及它这一支的条目
  （广度优先：先带全直接子条目，再往孙条目走）。默认输出就是**给 agent 的提示词**——默认条目是谁、
  目标树长什么样、哪些命令会省略 `<ref>`、写字段前该看什么、条目多了该怎么缩小范围；`--json` 另给结构化字段。
- **默认条目（`settings.defaultEntry`）**：存条目 id（设置时按标题归一）。省略 `<ref>` 的
  `entry get / update / table / history / field-history / add-field / field-update / entry context /
  source get / add / update` 都作用在它上面。删除 / 移动 / 改标题仍必须显式给 id——破坏性动作不走默认条目。
  默认条目被删掉时 `status` 不报错，而是明确说「设置里的默认条目不在了」并给重设指引。
- **上下文条数（`settings.entryScopeLimit`）**：默认 5，范围 1–50。`status` 超出时明说「还有 N 条没带出来」，
  并提示用 `entry context` / `entry list --parent` 缩小范围，避免 agent 在十几条里认错条目。
- **条目 `desc`（Schema v10：`entries.description`）**：每条条目的一句话说明，`entry add --desc` /
  `entry update --desc` 写入；`entry get / list / context`、`export` / `import`、面板条目页标题下方都会带上。
  desc 是条目属性而不是字段：不占块版式、不进完整度，也不出现在 `values` 里。
  `entry list --missing-desc` 一次列出还没写说明的条目，`status` 也会报「其中 N 条还没写 desc」。
- **面板**：设置页「默认条目 + 上下文条数上限」两项；条目页标题下新增 desc 输入，随「保存」一起提交
  （自动保存与字段回写同样带上）。
- **迁移**：v9 → v10 只加一列，旧条目的值 / 结构 / 父子关系原样保留，desc 为空串。
- **测试**：新增 `status.test.mjs`（默认条目回落、BFS 截断、desc 往返、删除后 graceful）与
  `db-v10.test.mjs`（迁移保真）；受影响的迁移/契约断言同步到 v10。
- **skill 文档**：SKILL.md 新增「第 0 步：先 `status` 拿上下文」与默认条目/desc 规则表；
  A01（定位顺序）/ A02（先定父级）/ A03（回写落点）/ A04（key 不受默认条目影响）/ A06（存完设默认）/
  A15（`--missing-desc`、tag 与 desc 分工）、B01（默认条目章节）/ B03（三个新坑）/ B04（换项目换默认条目）
  同步融入；`skill install` 到本机后新对话直接生效。

## [0.44.0] - 2026-11-21（任务 #46 / #51 / #52 / #54）

**密钥归一为普通字段：安全 list&lt;kv&gt; 进入 field + entry 模型。**

- **数据模型**：`secret` 不再是 `kv:true` 的特殊模板，而是普通条目模板 + 一个 `keys` 结构清单字段；
  行是 `{ name, value }`，`name` 明文、`value` 用与顶层敏感字段相同的 AES-256-GCM 边界密文落盘。
- **Schema v8**：删除 `templates.kv` 列——运行时不再读写该标记，schema 也只剩「模板 + 字段 + 条目」；
  旧数据（模板/字段/条目）原样保留，升级前照常留快照。
- **CLI**：`key set/get/list/remove` 默认读写 `keys` 字段；第一次 `key set` 建一个标题「密钥」的承载条目，
  后续键都进同一清单。`key remove` 只删一行，删空后字段置 `null`，不删承载条目。`--entry` 可指定承载条目。
- **旧数据**：已有 `kv:true` 模板与「一条一键、单值 `value` 字段」的旧条目保留原形状，`key *` 以 legacy
  模式继续读写，不自动迁移、不删值；要收敛时显式运行下面的 `key consolidate`。
- **旧库归一（任务 #50）**：新增 `key consolidate`（`POST /api/keys/consolidate`）——把旧单值密钥条目合并进
  一个 `keys` 清单条目，公共空白容器本身转成承载条目，最终树上只剩一个节点；旧值先解密、再按新密文边界
  重新加密，PEM 等尾随换行逐字保留；`--dry-run` 只算不改，重复运行幂等。本轮工作区已按此迁移（迁移前快照保留）。
- **Web**：移除 `KvTable` 表格特例与模板行的 `KV` 标签，密钥页就是普通条目页 + 结构清单字段。
- **模板/API**：模板摘要、bootstrap、`template dump` 不再下发 `kv` 标记；`template update --kv` 删除。
- **修复**：结构清单回写时保留已有密文对象，避免 `key set` 把旧行密文 `String()` 成 `[object Object]`。
- **清理**：删掉 20 个全仓无调用的导出（迁移步骤表、事务深度、退出码、原子 JSON、路径工具、
  source 摘要、store/vault/tree/nav 的旧封装等），覆盖率基线从 90.12% 行升到 90.31%。
- **字段配置**：模板编辑器的「属性」补上 `select.options`、`maxItems` / `maxRows`、`defaultValue`、
  表格「显示表尾统计」；字段提示统一在块头展示，不再只散落在 file/md/table 控件里。
- **字段定义**：删除无行为支撑的 `file.kind` 与和 `maxItems` 重复的 `EntryListFieldDef.maxRows`；
  table 的 `maxRows` 支持用 `null` 清空。
- **定位修复**：面板「复制条目定位」不再生成 `entry get/update --template`——条目 id 是唯一存储单元，
  `--template` 只在按标题定位同名字段时作可选消歧；定位行仍是 `nxsk://entry/<id>`。
- **条目快速存为模板（任务 #48）**：条目页顶栏新增「存为模板」；弹窗预填 `tpl_<条目id>`、条目名称与说明，
  保存的是条目当前字段结构（只抄结构、不抄值）。有未保存改动时先拦截，避免模板抄到旧结构；
  Web SOP 增加浏览器回归步骤，断言新模板无条目、但带上条目内新增字段。
- **创建条目闭环（任务 #49）**：Web 新建条目统一走一个创建弹窗——根目录、树节点「＋」、条目模板页都可在
  创建时选择模板或显式空白条目；子条目默认空白，不再继承父条目的模板。父子目录关系与模板选择彻底分开
  （`onAddEntry` 只收 parent，不再把父模板当默认模板）；弹窗展示所选模板的字段数与说明，并说明
  「模板只初始化、建完独立演化」，创建 toast 标出本次初始化模板。Web SOP 补浏览器回归。

### 0.44 · 任务 #51：标签、快速搜索与 skill 条目优先

- **Schema v9 · 模板默认 tag**：`templates.tags` 列；非空白模板默认 `[模板 id, 模板标题]`。
  `entry add --template` 把模板 tags 合并进条目 `tags`，显式 `--tags` 只追加；存量条目随迁移补齐并保留原 tag。
  `template update --tags` 整体替换模板默认值；`entry update --tags` 整体替换条目标签。
- **按标签检索**：`entry list --tag` / `--tag-mode all`；一个条目多 tag，默认任一命中。
- **快速搜索 API**：`entry search`（`GET /api/entries/search`）扫标题、模板标题/描述、tag、字段 key/label
  与非敏感字段值；只返回 `id/title/template/templateTags/tags/parent/updatedAt/fields` 等定位信息，
  不返回完整 values、不解密敏感字段。支持 `q/tag/tag-mode/template/parent/limit`，默认 50、上限 200。
- **skill 重构（条目优先）**：A01 改为「先认这一条，再决定写哪儿」的实操 SOP，不再以模板/命令清单开头；
  特殊字段一字段一 ref：A10 表格 / A11 结构清单 / A12 图文 / A13 grill / A14 快捷键 / A15 标签与搜索，
  file / source / secret 继续由 A05 / A03 / A04 承担；B04 补项目组织架构与布局。SKILL.md 路由表同步。
- **Web**：条目页顶栏低频动作收进「更多」菜单（复制定位 / 变化历史 / 存为模板 / 删除），只留保存/放弃；
  条目名下方显示 tag chips，模板工具条显示模板默认 tag；模板页把展开/收起/刷新/导入收进「更多」，
  打码显示改为单图标按钮；窄屏（≤700px）模板树改为两行式（名称一行、操作一行，先收起说明与计数），
  条目页改为「列表在上、正文在下」上下堆叠（列表限高可滚），不再让两列把正文挤成一条缝。
  新增的菜单与图标走 SVG 图标，不再摆文字按钮墙。
- **收尾复核修复**：条目 tags 写入统一 trim / 去空 / 去重；`saveEntryAsTemplate` 的新模板 tags 补上新标题；
  导入 overwrite 回填源条目 tags；窄屏隐藏左右栏拖宽把手，消除 390px 下 14px 横向溢出；
  A02 的 `titleField` 改为「先 add、再 update」；B02 清掉已删除的 `file.kind` 残留。
- **Web 标签编辑**：条目名下方 tag chips 旁加标签图标，模板工具条也加默认标签编辑入口；
  弹窗支持逗号/空格分隔、实时预览、trim/去空/去重；条目标签直接 PATCH，不重拉 dump，
  不会冲掉未保存的字段草稿；模板默认标签只影响以后新建的条目。

### 0.44 · 任务 #52：条目树导出、层级保留与设置全量备份

- **导入导出改为条目树**：移除按模板分栏 / 悬浮展开；左侧直接渲染 `bootstrap.tree`，
  支持多选、全选、清空，勾上级自动递归覆盖全部嵌套子条目，子级显示「已随上级选中」。
- **快速导出**：每个树行右侧一个下载图标，直接导出该条目及整棵子树，文件名带条目标题。
  图标默认 35% 透明常驻（hover / 聚焦全显），桌面上一眼能找到入口，触摸屏保持常亮。
- **层级随包走**：单包 manifest 条目新增 `parent/sort`；只选子树时父不在包里则落为根。
  整库 `bundle.json` 新增 `tree` 记录跨模板父子边（文件夹常在 `__blank__`、子条目在各自模板），
  导入时先按拓扑顺序落条目，等全部模板包完成后统一挂父，跨模板目录层级也能恢复。
- **设置页 · 全量备份**：新增「全量备份」页，复用同一个导入导出面板的 `fullOnly` 形态，
  范围固定为全部条目；「导出导入」页负责按条目树局部搬。
- **模板去聚类**：设置页删除旧的「条目模板管理 / 导航分组」入口——左侧导航本来就是条目树，
  模板只负责创建条目时的字段初始化，不再有按模板分组/隐藏的 UI；前端 `navManager / navModel`
  与设置页对应样式一并删除（后端旧 `navGroups / navHidden / navOrder` 仍兼容读取）。
- **选择语义收口**：全选只选根节点，取消一个根就整棵子树退出；父子同时勾选时按实际根计数，
  不会出现「显示 2 项、只出去 1 棵」。全量模式直接派生全根选择，按钮不再先闪一下灰。
- **窄屏**：从没手动开合过侧栏时，≤760px 默认收起 264px 侧栏，正文独占；手动选择仍会记住。
- **模板批量删除收进 More**：默认页不再常驻「全选 + 执行选中」的红色批量条，也不摆每行勾选框；
  从顶部 More「批量删除…」显式进入后才出现全选 / 删除选中 / 退出，删完自动退出批量模式。
  条目行尾的「×」也改成 hover / 键盘聚焦才显形（触摸屏常驻）。
- **低频操作继续收 More**：条目模板行只留一个 kebab（改名 / 编辑字段与结构 / 信息 / 删除）；模板 id 与默认 tag
  相同时不再重复挂 Tag；条目工具条也只补模板的额外 tag（等于 id / 标题的默认 tag 不再与标题并排重复，
  条目标签仍在标题下集中显示一次）。附件卡片只留「下载 + More」，工具栏只留「上传 + More」；条目正文版式栏把
  「重置版式 / 表单视图」收进一个 kebab，版面只余一个图标。对应 Web 回归选择器同步改走菜单项。
- **Web 回归**：`tests/web-sop.mjs` 增加导出树步骤（勾文件夹覆盖子条目、快速导出下载 ZIP、
  断言 bundle 的条目数与跨模板 `tree` 父子边）；unit 增加单模板嵌套与跨模板 bundle 层级往返。

### 0.44 · 任务 #54：全站去黑色色块

- **强调色统一为柔和蓝**：新增 `--accent: #2563eb / --accent-strong / --accent-soft`，墨色 `--ink`
  只用于文字，不再做任何背景。主按钮、勾选框 accent、grill 选中项与确认按钮、拖拽指示线、
  选中行侧条、虚线拖放框、焦点圈全部改蓝；强调标签改浅蓝底。
- **toast 改白底浅影卡片**（错误仍红底）；**图片放大查看器**从近黑全屏底改浅色磨砂底。
- **antd 主题同步**：`colorPrimary / colorInfo` 改蓝，Tooltip 显式白底浅影，不再是默认黑底提示。
- **logo 与 favicon 重着色**：侧栏品牌图标原为深棕近黑色块（PNG），按像素插值映射重着色为
  蓝底白字（字形与抗锯齿逐像素保留），favicon 16/32/48 与 .ico 一并重生成。
- **验证**：自动化扫描导出 / 模板 / 条目 / 附件 / 设置五页（含勾选态），黑色色块计数全部为 0；
  lint / typecheck / build / smoke 144 / unit 477 全绿。

## [未发布] 0.42（任务 #36）

**0.43 数据模型重构：条目模板成为唯一模板概念，条目成为唯一内容节点，左侧导航改成目录树（任务 #45）。**

- **术语统一**：原容器概念全部并入「条目模板」；领域类型 / Store / Boot / API / CLI / 前端模块 / 文档只保留这一套命名。
  旧命令组与 `--section` 参数不再暴露；历史迁移 SQL 与 attachments 内部指针 kind 保留兼容。
- **Notion 式条目模板管理**：条目模板管理页补齐改名 / 编辑 / 信息 / 删除四类行操作，删除是真删模板
  （条目回落到空白模板，条目不删）；左侧 `⠿` 把手拖动排序，落点线表示插到某行前/后，整份顺序走
  `template reorder` 一次落盘；新建条目模板自动排到末尾。左侧目录树也支持拖动：拖到条目中央 = 收成子条目，
  拖到行上/下缘 = 插到兄弟前/后，后端 `entry move --before/--after` 负责精确落位并重编号 sort。
- **DB v7**：`templates/fields` → `templates/template_fields`；`entries.section_id` → `entries.template_id`；
  新增 `folders(entry_id, parent_id, sort)`，每个条目恰好一行，根节点 `parent_id=NULL`。
  不建外键：删模板不连带删条目，父子合法性由服务层校验。
- **迁移**：每个旧条目模板生成一条空 folder 条目（`__blank__` 模板），原条目挂到该 folder 下；
  旧 `template_field_id` 复合串 `<section_id>:<key>` 原样保留。内置空白模板 `__blank__`（显示名「无模板」），
  folder 节点与无模板条目使用，永远不补 source 袋。
- **语义**：条目模板只用于建条目时初始化；建完条目按自身结构行演化，条目模板再改不回刷。
  `template remove` 删除条目模板、不删条目；删有子条目的条目才删整棵子树。
- **新增 CLI**：`entry tree` / `entry context` / `entry move` / `entry move-many` /
  `entry save-as-template`；`entry add` 支持 `--template` / `--parent`。
- **Web**：左侧导航改成 Lion 式目录树（文件夹/文件图标、展开三角、子条目数、按标题搜索、
  右键打开/复制链接/新建子条目/展开折叠、宽度拖拽与展开态持久化）；条目页按树父链生成面包屑。
- **测试**：新增 v7 迁移、目录树/成环/子树删除、条目保存模板与删除条目模板不删条目用例；
  旧测试按「空白模板也是模板」与 v7 表名更新。

**「组」从条目模板级结构变成一种字段类型：底层只有 field。**

### Fixed

- **组内字段 / 块换序回归，以及「拖了但没存」的版式（任务 #44）**：
  - `dictEditor.tsx` 的分组面板改成按 `fieldList` **切段**推导（`groupPanelsOf()`：组字段 + 紧跟的成员为一段），
    不再用「组列表 + 孤儿字段」那套两处推导；组字段自己不会再被当成孤儿另立一个面板，
    拖拽回写也从 `PATCH { groups }`（旧结构）改为 `PATCH { fields: flat }`（唯一真相）。
  - 条目页块高度改成取「控件盒子高度」与「块体 `scrollHeight`」的**较大值**，
    并给 `.blk-body` 一条滚动兜底——网格行按 8px 取整差几像素时，内容是**能滚**而不是被裁掉一行（附图 2）。
- **UI 里一个分组内部顺序拖不动（任务 #44 的原始反馈）**：实测两块拖拽（条目页块换序、条目模板属性编辑器字段换序）
  在数据库与 DOM 两侧都可用；反馈来自**旧服务进程 + 旧前端资产**的错配（旧进程内存里还是 schema-v6 之前的结构）。
  已用当前构建重启服务，并把这两条交互钉进浏览器 SOP 回归。
- **条目页的「保存 / 删除条目」不再埋在整页最底部（任务 #43）**：保存、放弃改动、变化历史、删除条目
  收进条目顶部常驻操作条——长条目滚到一半也能直接保存或删除，不用翻到底。
  底部只保留「还有 N 项没填 / 已标不填」这类提示；完整度徽标挪到条目名旁边，窄窗口也不挤掉按钮。
- **空条目模板能就地新建条目（任务 #43）**：条目列表头新增「＋ 新建」，空态文案改为「点上方「＋ 新建」创建第一条」，
  不再只靠侧栏条目模板名右侧的小加号；新建 / 删除条目后地址栏同步（新建带 `?entry=<id>`，删除回 `#/<条目模板>`）。
- **新建条目的输入框提示改为「给这条起个名字」**：此前会漏出字段 key（例如 `name`），看不懂要填什么。

### Added

- **`grill` 对齐确认字段（Grill & Ack）**：AI 把需要用户拍板的问题写成 JSON
  （单选 / 多选 / 填空 / 确认，每题带备注），条目里只露一个很小的状态按钮，点开走
  `Peek` 三态子页面（侧边 / 居中 / 整页，默认整页）逐条回答；必答全答完才能
  「确认并回写」，`ack` 与答案一起留在字段里，agent 用 `entry get` 读回执。
  值形状、最小写法与 `ack` 判定见 README 与随包 skill `B02-字段类型与格式`。
- **浏览器 SOP 测试 `tests/web-sop.mjs`（`pnpm run test:web`，任务 #44）**：真起服务（一次性 `NX_SK_HOME`）+ headless Chrome，
  跑完一条新条目模板的完整生命周期——
  新建条目模板（带模板）→ 新建条目 → 条目内加扩展字段 → 填值 → 点「保存」并回读服务端确认落库 →
  组内拖块换序（核对版式落盘）→ 条目模板属性编辑器里组内字段换序（核对 `fieldList.keys` 落盘）→
  块内容不被裁 → 浏览器零报错 → 删条目 → 删条目模板。本机没有 Chrome / `playwright-core` 时自动 skip。

### Changed

- **侧栏工具页移到底部（任务 #42）**：条目模板 / 附件 / 导出导入 / 设置不再混在条目模板树里，
  改成侧栏底部常驻的一列按钮（当前页高亮，右键菜单保留），树只放内容层级；
  搜索时按标题过滤，没命中就不占位。
- **页面底部的「同构 CLI 命令」提示整块移除（任务 #41）**：条目、条目模板、附件、导出导入、设置等页
  不再在底部列出 `nx-sk entry …` 命令串，界面只留操作本身；`CliHints` 组件与其样式一并删掉。
- **随包 skill 合并成一个（任务 #38）**：原先并列分发的四个用户向 skill（`sk-needdo` /
  `sk-source` / `sk-pdf` / `sk-thesis`）收进唯一入口 `nx-sk`，`assets/` 下只剩一个可分发目录。
  组织方式照 nv-kv 的 asset skill：**A 序列 = 用户场景 SOP**（`A01-填一条信息` … `A09-搬走一个条目模板`）、
  **B 序列 = 格式与字段用法**（`B01-概念与放置` / `B02-字段类型与格式` / `B03-踩坑合集`）。
  原有 `00-design` / `10-templates-entries` / `15-special-fields` / `20-secrets` + `30-credentials` /
  `40-files` / `50-deploy` / `60-transfer` 全部按序列改名，密钥与凭据合成一篇（两部分）。
  **A 引用 B、不复制**：值形状与公式只在 B02 写一份。
- **A 序列统一改成动作句（#39 反馈）**：`A01-填一条信息` / `A02-整理一堆乱资料` / `A03-把原件回写进条目` /
  `A04-存密钥和凭据` / `A05-收一份附件` / `A06-存一份部署配置` / `A07-把PDF转成图文SOP` /
  `A08-排一篇论文格式` / `A09-搬走一个条目模板`——文件名就是「做这件事」；B 序列仍是名词知识。
- **脚本与模板跟着 skill 走**：`sk-pdf` 的三个脚本、`sk-thesis` 的模板生成脚本与 `.docx` 模板迁到
  `assets/nx-sk/scripts/` 与 `assets/nx-sk/templates/`；`pdf_deps.py` 由 `_deps.py` 改名。
  `skill install` 装一次就拿到「SOP + 脚本 + 模板」，不再需要装四个。
- **门禁跟着改口径**：一致性测试的路由表对账改为 A/B 双序列（各自序号连续、不重复），
  冒烟改钉「`skill list` 只有一个 nx-sk + A07/B02 取得到 + 脚本与论文模板在位」；
  随包手册仍不许出现源码路径与构建工具链。
- 装过旧 skill 的机器：`nx-sk skill install --force` 重装 `nx-sk` 即可，旧目录
  （`~/.claude/skills/sk-*`）不会被自动删除，可手动清掉。
- **原始资料侧栏（任务 #37）**：清单与正文之间加了可拖拽分栏线——拖左右改宽、松手记住宽度
  （`nx-sk-source-list-w`）、双击复原 264；拖动时全局光标变 `col-resize`。清单栏补 `min-width:0`，
  否则长文件名会把自动最小宽顶住，拖线走了栏却不跟着走。
- **模型**：`template.groups[]` 与 `field.group` 一起退役。组是 `type: 'group'` 的字段，
  用 `keys` 引用同条目模板其他字段（组成员还能是另一个组字段 → 支持嵌套）。
  面板/CLI 的「分组」措辞与操作名（`add-group` / `rename-group` / `move-group` /
  `remove-group`、`--group`）**全部保留**，只是底层落成一条字段。
- **唯一实现** `src/shared/fields/structure.ts`（零依赖、前后端共用）：
  `isGroupDef` / `groupKeysOf` / `structureOf` / `groupOfField` / `normalizeStructure` /
  `boardGroupsOf` / `freeGroupKey`。归一化的五步不变量（key 去重 → 成员必须存在且非自己 →
  每字段至多一个父、断环 → 孤儿归根组 → `keys` 按父关系写回）读路径与写路径共用一份。
- **模板**：作者态仍是 `groups[] + f(...group)`（写手友好），落到存储时由
  `templateFieldDefs()` 折成组字段 + 普通字段；KV 模板不生成组（它是一张表）。
  组 key 与成员字段 key 撞名时自动改名（`source` → `sourceGroup`，`education` → `educationGroup`），
  否则同 key 空间会丢掉成员字段。
- **写入**：`template update` 的全部结构操作改走 `src/modules/templates/structure.ts`
  的纯函数算子；「只给 `groups`」= 按 key 对齐改名重排，「只给 `fields`」= 按成员归属重建组。
- **读出口**：`template get` 的 `fieldList`、`template dump`、`entry get` 的 `entryFields`
  都在原样字段上**补一个派生的 `group`**（归属组 key）与组字段自己的 `keys`；
  `groupList` 仍下发 `{id,title}`，agent 与面板的读法不变。
- **版式**：`groupsForLayout()` 只从 `template.fields` 推导，面板块的分组语义不变。

### DB（schema v5 → v6，一次迁移，无运行时兼容）

- 新增 `v6.sql` + `v6-apply.ts`：捕获 groups / fields / entry_fields / field_data / entry_attach →
  每组折成组字段行（撞 key 加 `Group` 后缀，孤儿归 `root`）→ 重建 fields（组行在前、叶子按原 sort）→
  重建 entry_fields（存量行 spec 去 `group`，每条再补组行）→ 换表重建索引 → `DROP TABLE groups`。
- 迁移前自动整库快照（`~/nx-sk/migrate/<时间>-pre-v5-to-v6.db`）。
- `STORE_VERSION` 4（JSON 侧）：`store.json` 里旧形状的分组在**首启导入那一次**折成组字段，
  之后的读写只认新形状。

### Fixed

- **面板「收起再展开」后字段内容看似消失（#40）**：折叠会卸载 `.panel-body`，而网格的宽度
  测量只在组件挂载时观察当时那个节点，展开后的新节点没人观察 → 网格按折叠前的旧宽度排版，
  块被压成窄条 / 内容被裁掉。正文改为「展开时才挂载」的独立组件，并自带 callback ref 的
  `ResizeObserver`（节点一挂上就量、宽度变化即更新），每次展开重新量宽。
- 完整度不再把组字段计入分母（容器没有可填的值）。
- `validateFieldDef` 的早退（一次重构误加 `return`）修掉——它会让类型专属校验整段失效。

### 验证

- lint 0 error · typecheck 通过 · unit **472/472** · build 成功 · smoke **142/142**
- 真实库（13 条目模板 / 57 条目）跑通 5→6：`groups` 表已删、各条目模板组与字段一一对上，
  `template get` 的分组渲染与迁移前一致

## [0.41.0] - 2026-11-14

**任务 #33（#28 的验收反馈）：侧栏「＋」对齐到条目模板行最右边。**

### Fixed

- antd 的 title 容器默认按内容收缩，`.sb-row` 只有 101px 宽，「＋」贴在计数后面而不是行尾。
  让 `.ant-tree-node-content-wrapper` 与 `.sb-row` 撑满树节点的剩余宽度后，「＋」落到行尾
  （实测：侧栏宽 264，行右边缘 254，差的 10px 是行内 padding；计数仍在「＋」左边）。

### 验证

- lint 0 error（6 条 600 行提醒）· typecheck 通过 · unit **472/472** · build 成功 · smoke **142/142**
- 真机走查：几何量测（`＋` right=254 / `.sb` right=264）+ 截图目视；#28 的 15 项功能断言复跑全过

**任务 #28：「新建条目」从条目模板工具条挪到侧栏——每个条目模板行右侧一个「＋」。**

### Changed

- 侧栏条目模板行计数后面新增「＋」（悬停/键盘聚焦才显形，`title` 是「在「X」新建条目」）：
  不用先打开条目模板，点它直接在那个条目模板下建条目——读一次该条目模板 dump 拿名字标签/名字字段 →
  弹窗问名字 → `POST /api/entries`（名字同时写进名字字段）→ 侧栏缓存乐观补一条 →
  跳到新条目；省掉一次打开条目模板的往返。
- 条目模板工具条的「新建条目」改为兜底：只在**侧栏收起**（`sidebarCollapsed`，侧栏的「＋」够不着）
  时出现，两种入口不会同时出现。`ViewProps` 因此新增可选 `sidebarCollapsed`。
- 顺手修掉一个被这次入口暴露的老问题：`SectionView.load` 的闭包里读的是挂载时的 `ui.entry`
  （deps 刻意不含它），当新建条目落在**已打开**的条目模板里（sectionId 没变、组件不重挂）时，
  重拉 dump 会「兜底选中 entries[0]」，把刚建好的条目踢走。改成用 ref 取最新 `ui.entry`，
  并在创建后广播一次 `REFRESH_EVENT` 让当前条目模板重拉 dump。

### 验证

- lint 0 error（6 条 600 行提醒）· typecheck 通过 · unit **472/472** · build 成功 · smoke **142/142**
- 真机走查（Chrome headless + 独立 walk28 沙箱 home，15 项断言全过）：悬停显形、title 文案、
  侧栏展开时工具条无重复「新建条目」、弹窗文案带条目模板名、创建后跳转并选中新条目、
  名称字段同值、侧栏树立刻可见、刷新后仍在库里、侧栏收起后兜底按钮出现/展开后消失、无 console 报错
- 走查只动了自己新建的测试条目（结束时已删除），未触碰其它数据

**任务 #30：条目模板工具条的「刷新」与顶栏「刷新数据」合并成一个入口。**

### Changed

- 刷新只在顶栏留一个「刷新数据」：点它先重拉 `bootstrap`（侧栏计数 / 设置），再广播
  `REFRESH_EVENT`（`store.tsx` 导出），条目模板页收到后重拉自己的 `/dump`——原来工具条那个
  「刷新」删掉，两个按钮做的事现在合成了一步。
- 事件广播不绑定具体模块：工具页（设置 / 导入导出）没有订阅者，点刷新只做 bootstrap 重拉。

### 验证

- lint 0 error（6 条 600 行提醒）· typecheck 通过 · unit **472/472** · build 成功 · smoke **142/142**
- 真机走查（Chrome headless）：全页只剩 1 个「刷新」类按钮；点它同时发出 `/api/bootstrap`
  与 `/api/templates/accounts/dump` 两个请求，刷新后仍选中原条目且内容不变；设置页点刷新无报错。

**任务 #29：条目详情里重复的面包屑合并为一条。**

### Changed

- 条目详情卡片头不再重复「条目模板 › 条目」这条面包屑（窗口顶栏已经有了「分组 › 条目模板 › 条目」）；
  原先挂在这条面包屑上的「点击复制定位」改为顶栏常显的 `⧉` 按钮，复制文本与 toast 文案不变，
  `.crumb-sec/-sep/-ent/-copy` 四条只为它存在的样式一并删除。

### 验证

- lint 0 error（6 条 600 行提醒）· typecheck 通过 · unit **472/472** · build 成功 · smoke **142/142**
- 真机走查（Chrome headless，1440×950）：全页只剩一条 antd 面包屑，卡片头无 `›`、保留 id 与
  `⧉`；点 `⧉` 出现「已复制条目定位」toast，剪贴板内容为 `nx-sk 条目 · 条目模板「平台账号」…`
- 已知未做：`D:\a_js` 下仍无法新建文件（git 提交与 patch 落盘受阻），见回报

**任务 #27：字段值历史版本 + 条目变化时间线 + 单字段恢复 + 保留策略设置。**

### Added

- schema v5：新增 `field_history`（`entry_field_id` + 单调 `rev` + 值快照 + `op/source/at`）。
  **无外键**——`writeStore` 是全量重写，CASCADE 会把历史一起清空；改为重建后清理
  `entry_field_id NOT IN (SELECT id FROM entry_fields)` 的孤儿历史。
- 写入侧 diff（`repo.ts`）：只对「值真的变了」的字段追加历史；同值重写（布局保存、
  自动保存空转）不产生版本；清空记 `op='clear'`；首次建库/导入（rev 0）不记噪声。
- CLI：`entry field-history <条目> --key <字段>`（rev 倒序 + 当前值）、
  `entry history <条目>`（全字段变化时间线，按时间倒序）、
  `entry field-restore <条目> --key <字段> --rev <版本号>`（恢复；`--dry-run` 预览）。
- HTTP：`GET /api/entries/:ref/fields/:key/history`、`GET /api/entries/:ref/history`、
  `POST /api/entries/:ref/fields/:key/restore`。
- 面板：块头「⋯」新增「变化历史…」弹窗（版本列表 + 恢复此版）；条目底部新增
  「变化历史」按钮（本条目全字段时间线，旧值 → 新值）。恢复会自动重读条目与 bootstrap。
- 设置：`historyMode`（count/time）、`historyCount`（默认 50，1–1000）、`historyDays`
  （默认 90，1–3650）；保存后立即全库裁剪存量历史。设置页「默认行为」新增「字段历史保留」行。
- `docs/field-history.md` 更新为实现版：schema、diff、恢复语义、保留策略、里程碑状态与
  初稿差异（合并窗口未采用、无外键、无标题历史）。

### 验证

- lint 0 error（7 条 600 行提醒，其中 `core/db/repo.ts` 660 行含本次历史 diff 接线）
- typecheck 通过 · unit **472/472**（+6 历史专项；迁移测试对齐当前版本与 12 张表）·
  build 成功 · smoke **142/142**
- CLI 真机走查（隔离 home）：建条目 → 改值 → `entry field-history` 看到 v1/v2、
  `entry history` 时间线按时间倒序、`field-restore --rev 1` 写回旧值并追加 restore 版本；
  `--dry-run` 不改值；v4 库首次打开自动升 v5、原有数据与历史起点正常。

**任务 #26：设置里新增「编辑后自动保存」偏好；字段历史版本机制设计稿。**

### Added

- 设置项 `autoSaveFields`（默认**关**，`setting set --key autoSaveFields --value 是|否` 与设置页「默认行为」同源）：开启后，条目编辑停手 800ms 自动保存，不再依赖用户记得点「保存」。
  - 复用同一条保存链（`PATCH /api/entries/:id` → 重读 dump → 刷新 bootstrap），不新增接口；改动计数、`beforeunload` 提醒、手动保存/放弃改动按钮全部原样保留。
  - 关闭时（默认）完全走旧路径，行为与之前逐字一致。
  - `save` 每渲染都是新函数，自动保存用 ref 取最新一版并做 800ms 防抖；组件卸载/切条目时清计时器，不会跨条目串写。
- `docs/field-history.md`：字段级历史版本设计稿——schema v5 `field_history` 表（`rev` 单调版本号 + 值快照）、`writeStore` 写入侧 diff（全量重写不能无脑追加）、5 分钟合并窗口抵抗自动保存噪声、CLI/HTTP/面板三处入口、恢复语义（恢复也进历史、可再撤销）、保留策略与里程碑。

### 验证

- lint 0 error（7 条 600 行提醒，其中 `entries/view.tsx` 618 行含本任务新增的自动保存逻辑）/ typecheck / unit **466/466**（+3：默认关、布尔/CLI 字符串归一、PATCH 语义与 renderSettings 是/否）/ build / smoke **142/142**。
- 真机走查（隔离 home + 本机 Chrome）：设置页「默认行为」勾选 → 顶部「保存」→ 落盘 `autoSaveFields=true`；回条目页改字段停手约 1s，改动自动落盘（保存按钮回落为禁用，刷新后新值仍在）；关闭偏好后用同样操作等 2 秒，仍是「1 处改动未保存」且服务端值未变（旧手动流程零变化）。

**任务 #25（#24 的再验收反馈）：修「条目内自建字段不触发保存」的真根因 + 悬浮直接渲染被引用字段整块。**

### Fixed

- **条目内独自添加的字段（扩展字段）的改动不进脏值判定**——`dirty` 只遍历条目模板字典 `data.fields`，扩展字段不在字典里，于是改了值顶栏不出现「保存」、值也存不下去。debug 引用因此看着「悬浮不更新」：引用从未被保存过。判据改为**本条目的结构行**（`entryFields`，含模板行与扩展行），字典仅在老数据缺结构行时兜底。这个 bug 同时影响所有扩展字段（不止 debug），属数据丢失级。

### Changed

- **悬浮预览改为底部寄存框**（#25 验收反馈原文：「悬浮 直接出现对应的块显示 提供基础的底部框 然后悬浮 就加载对应的块的整体 filed 进行显示」）：
  - 悬浮引用格子 → 视口底部弹出寄存框（宽 720px、最高 46vh、可滚），**field 引用直接渲染那一块的真实控件**（标签 + 类型 + 控件本体，`fieldset disabled` + pointer-events 只读）；条目/附件/条目模板仍走文本摘要。md / table / file / source / debug 退回文本——它们要么拉附件/起编辑器，要么递归渲染 debug 自身。
  - 每次进入格子都重查一次（同一格子重复悬浮也算），格子内联值与寄存框内容一起刷新——「鼠标一停就是此刻的值」。
  - 关闭规则：Esc / 页面滚动（框内滚动除外）/ 指针离开格子与框 260ms；框内可停留阅读，不再跟着鼠标飘。

### 验证

- lint 0 error / typecheck / unit **464/464** / build / smoke **142/142** 零削弱。
- 真机走查 15/15（Playwright + 本机 Chrome，隔离 home 7881，**全程走用户路径**）：条目内「＋ 添加字段」建 debug 扩展字段 → 加引用后顶栏出现「1 处改动未保存」+ 保存按钮（根因复现/修复）→ 保存并重载后引用仍在（CLI `entry get` 核对落盘值）→ 悬浮出底部寄存框且渲染真实 input、值正确 → CLI 外部改值后重新悬浮，格子与寄存框同步新值 → Esc 关闭 → console 零错误。

**任务 #24（#23 的再验收反馈）：引用格子内联具体内容 + 块头 `⋯` 更多菜单（查看 / 编辑 / 删除）。**

### Added

- `entry field-update <ref> --key <k> [--label <新显示名>] [--hint <描述>] [--dry-run]`（CLI + `PATCH /api/entries/:ref/fields/:key` 同源）：改**条目内一个字段的属性**（显示名 / 描述）。只写这一条条目的结构行（`entry_fields.label/hint` 与 `spec` 同步，`spec` 是 FieldDef 的保真源——不同步会出现「块头新名、引用浮层旧名」），条目模板字典、其他条目、字段值都不动；内置「原始资料」不给改，已脱离的字段要求先恢复；同值报 `skipped/unchanged` 不写盘。
- 面板块头新增 `⋯` 菜单（替换原来的单个 `×`）：**查看字段**（定义 + 当前值 + 可复制 locator）、**编辑字段属性…**（显示名 / 描述，写时复制）、**从本条目移除 / 删除扩展字段**（沿用 #20 语义与确认文案）。浮层用 portal + fixed 渲染——块的根节点是 `overflow: hidden`（高度由网格锁着），`<details>` 式下拉会被裁掉。

### Changed

- **debug 引用格子改为内容优先**（#24 验收反馈原文：「内连值的具体内容呀 你内联 filed 的 tag 标签干嘛」）：主文本直接是被引用位置的实时内容——字段=**值**（空值显示「（空）」）、条目=条目名、附件=文件名、条目模板=标题；不再内联「字段」类种类标签与字段名，量词（条目完整度 / 附件字节 / 条目数）降为次文本。悬浮浮层仍是详情形态（种类 + 名称 + 值 + locator）。
- 字段提示文案同步：「格子内联实时值」→「格子内联显示内容」。

### 验证

- lint（0 error）/ typecheck / unit **464/464**（+5 field-update 专项：只落条目行、字典与其他条目零污染、spec 与镜像列不分叉、校验与 dry-run）/ build / smoke **142/142** 零削弱。
- 真机走查 22/22（Playwright + 本机 Chrome，隔离 home 7879）：格子内联具体值且无「字段」标签、悬浮详情不回归、块头 `⋯` 三动作齐全、浮层未被块体裁掉、查看弹窗含定义/定位符/当前值、编辑后块头改名且值保留（资源定位读到新名、其他条目与字典不变）、移除→管理条→恢复闭环、console 零错误。

**任务 #18：统一内部资源定位 + schema v4（字段类型不再被 DB CHECK 约束）+ debug 引用字段 + 侧栏全局检索与悬浮预览。**

### Added

- `shared/locator.ts`：内部资源定位符唯一实现——`nx-sk://template/<id>`、`entry/<id>`、`field/<条目或条目模板>/<key>`、`file/<id>`；parse 对脏输入返回 null 不抛；旧复合串 `<条目模板>:<key>` 兼容读（磁盘格式零改动）。只读出口 `resolve`（CLI/HTTP）：给 locator 返回存在性与摘要，字段值密文默认打码。
- `nx-sk resource search`（CLI + `GET /api/resources/search`）：跨条目模板/条目/字段/附件全局检索，返回 locator+标题+定位信息。
- **`debug` 字段类型**（引用型）：值 `{v:1, refs:[locator…]}` 自描述文档，非法项丢弃计入 warnings 不炸；面板渲染成**小格子**——悬浮预览引用内容（密文打码）、点击复制 locator、× 删除、「＋ 引用资源」走检索面板选择；失效引用标灰「已失效」。
- **schema v4**：重建 fields/entry_fields 去掉 type 的 CHECK 枚举——**加新字段类型不再需要改库**（合法性由 validateFieldDef/behaviorOf 运行时保证，FIELD_TYPES 仍是唯一清单）。
- 侧栏搜索升级：结果按「当前条目字段 / 全局字段 / 条目」三类分组，点字段结果直达条目并滚动定位+短暂高亮对应块。
- 条目定位文本补一行 `定位: <locator>`（原两行 CLI 文案逐字不变，单测钉住）。

### 验证

- lint / typecheck / unit **431/431** / build / smoke **137/137**（零削弱）。
- v4 迁移保真：真 v3 库升级前后四表逐行 deepEqual、id 全等、幂等、坏脚本回滚；期间发现并修复 1 个真缺陷（v4 apply 重复建索引使 0→4 全链必炸）。
- 真机走查 25/25（Playwright + 本机 Chrome、隔离 home 7873）：三类检索、字段定位高亮、添加引用、格子标题、悬浮预览、失效标灰、locator 复制剪贴板校验、右键菜单/定位文本不回归、console 零错误。

### Changed

- **#19 验收反馈**：条目页「字段=值 快填」旁路撤除——条目内加字段只留「＋ 添加字段」正门（弹窗表单）；CLI/agent 的 `--set 未知键` 自动登记通路不受影响，退役的只是这块 UI 与其样式。
- **任务 #20：条目级字段移除与恢复**（补齐 #15 添加的逆向操作，v3 写时复制模型）：
  - `entry remove-field <ref> --key <k> [--restore] [--dry-run]`（CLI + `DELETE /api/entries/:ref/fields/:key` 同源）：**扩展字段=硬删**（entry_fields 行删除，field_data 随 CASCADE 走，值没了就是没了）；**模板字段=脱离（detach）**——行保留、meta 记 `{"detached":1}`，该条目不再渲染/序列化/计完整度这个字段，**条目模板字典与其他条目零影响**；`--restore` 去掉标记，值原样回来（脱离从不动 field_data）。内置「原始资料」（source）不给删，与字典侧同纪律。
  - 读边界统一过滤脱离行：`readStore` 的 values、`serializeEntry`（新输出 `detachedFields: [{key,label}]`，entryFields 每项带 `template` 出身标记）、`completeness`、字段台账、资源 locator、template dump 的表格现值、transfer 导出。
  - **writeStore 防复活**（本轮最容易踩的坑）：存量条目按捕获行原样恢复时，脱离行跳过「values 缺行补模板/占位行」逻辑、值由捕获行原样带回 field_data——删了不会在下次保存时复活，值不会在全量重写中丢失；detach/restore/硬删都推进 rev，陈旧 Store 对象提交撞 BLOCKED 而不是静默覆数据。
  - 面板：块头 hover 出无边框 `×`（BlockBoard 新可选 prop `onRemoveField`，kvTable 等调用点零影响）——模板字段弹「从本条目移除…（不影响预置模板与其他条目）」、扩展字段弹 danger「值会一并删除，不可恢复」；add-field-bar 下方新增「已脱离」弱字 chips 管理条，每个带「恢复」按钮。
  - 契约测试同步：dump 条目键白名单加入 `detachedFields`。
  - 验证：unit **438/438**（+7 remove-field 专项，含「detach 后连续两次 updateEntry 不复活」）/ smoke 137/137 零削弱；真机走查 17/17（Playwright + 本机 Chrome，隔离 home 7875）：hover 出 ×、移除→块消失+chip、恢复→块与值回来、扩展硬删→块与值都没、刷新持久化、dialog 取消不写、console 零错误。期间发现并修复 1 个真缺陷（writeStore 脱离判据误传 meta 对象，值在全量重写中丢失→restore 变 null）。
- **任务 #21（#18 验收反馈）：debug 引用只绑数据位置 + 格子内联数据板**（用户裁决原文：「debug字段引用具体的字段数据 不要引用结构」「结果至少是条目/条目-字段」「条目-field位置 而不是fielddata 从而可以实现内联数据板的功能 实时响应绑定的位置的结果」）：
  - **结构引用不收**：`nx-sk://template/…` 在 coerce 层丢弃进 warnings（语法无歧义）；模板字段引用 `nx-sk://field/<条目模板id>/<key>` 要查库才认得出，新增写入封装 `seal/debug.ts` 丢弃（warnings 带原因）。坏链仍保留（#18「坏链留证」不变）。`isStoredEmpty` 同步：refs 空但有 warnings 的文档不再被当空清掉——「引用为什么没了」的台账必须留档。
  - **内联数据板**：格子直接显示绑定位置的实时值（字段值截断内联、条目完整度、附件字节），悬浮预览仍是详情形态；值改→保存→reload→批量重解，格子跟着变，无需刷新页面。
  - 新出口 `resource resolve-batch`（`POST /api/resources/resolve-batch`，action 显式标 `readOnly` 豁免 dry-run 检查）：一次请求取回全部引用摘要，坏链不抛（每项自带 ok/error），值一律打码口径（reveal 不开这个口子）。
  - picker 改走 `resource search --scope debug`：只出条目/条目-字段（含模板行与扩展行，副题带条目名）/附件，条目模板与模板字段命中不出现——别让用户选了再被写入点丢。默认口径（侧栏三类检索）零改动。
  - demo 播种的 debug 引用同步改为条目级（指向示例条目自身与其名称字段）。
  - 文案随语义更新：「非法引用已忽略」→「引用已忽略」；picker 占位与提示语改口径。
  - 验证：unit **441/441**（coerce 拒结构、sealDebug 拒模板字段+坏链保留、warnings 留档、scope=debug 口径、resolve-batch 形状）/ smoke 137/137 零削弱；真机走查 22/22（Playwright + 本机 Chrome，隔离 home 7876）：格子内联实时值、悬浮预览、picker 无结构命中、改名称保存后格子实时刷新、CLI 混写结构引用被逐层丢弃且 warnings 可见、坏链标灰、resolve-batch 直测、复制 locator 不回归、console/HTTP 零错误。
- **任务 #22：CLI 面板代理——serve 存活时改走 HTTP 执行，根治 Windows 双进程开库冲突**（残留 mmap / disk I/O error）：
  - **portfile（`core/panel-port.ts`）**：serve 启动把**真实端口 + pid** 写进 `<home>/serve.json`（顺延端口也不丢），退出时只清自己写的；CLI 发现面板先读档案、校验 pid 存活，缺失/已死再探默认端口 7866。
  - **认领判据比端口复用更严**：app 名相同 **且 bootstrap 的 storePathRaw 与本 CLI 当前库路径相同** 才代理——`--store` / 环境变量换库、多面板并存（live + 临时 home）都不会被代理到别的库上；报不出库路径的老面板一律不认，宁可直跑。
  - **`POST /api/cli` 通用分发口**：body `{actionId, ctx, bodyB64?, fileName?}`，服务端按 id 查 ACTIONS 走**同一个 applySpec + run**，错误形状与 handleApi 逐条一致（INVALID_INPUT 同样补用法串）；Origin 纪律同写操作。统一走这个口是为了绕开 GET query 对 array/json/kv flag 的序列化问题。
  - **runCli 代理分支**：action 有 http 声明、未 `--direct`、未 `--store`、非 raw 下载口、且发现同库面板 → 代理执行；stdout 渲染（本地 action.render）、`--json` 形态、错误文案、exit code 与直跑**完全一致**（ctx 在本地 applySpec 后转发，服务端二次 coerce 幂等）。面板活着但代理失败/超时 → 报错（带端口与 action id），**不静默回退直连**；`--direct` 是显式逃生口。help/version/serve（无 http）与 raw 下载（直跑落盘）保持本地；binaryBody 上传以 base64 随 JSON 代理，本地文件读不到时原样转发让面板侧 service 报与直跑一致的错误。
  - 观测开关 `NX_SK_CLI_PROXY_DEBUG=1`：stderr 打一行「经面板代理 :端口 actionId」，供冒烟/走查验证路径归属，正常输出零影响。
  - 一致性测试新增反向断言：每条 http action（raw 除外）的路由必须解析回同一 id、binaryBody 必须带 file flag；`Action.readOnly` 显式豁免 dry-run 检查（#21 的 resolveBatch 同用）。
  - 验证：unit **459/459**（+proxy.test 10 项：portfile 语义/发现双判据/分发口错误形状/代理与直跑数据等价/kv·array·binaryBody 三形态等价）/ smoke **142/142**（+5 项：serve 在跑→代理执行带端口、--direct 跳过、代理与直跑输出等价、portfile 内容、serve 死后回落直跑）；lint/typecheck/build 全绿。
- **任务 #23（#21 的再验收反馈）：debug 数据板的实时性补到「悬浮/点击即查」**（用户裁决原文：「至少悬浮的时候 保证每次都是实时查值 如果有值就更新呀 动态绑定的 我不求完全那个元素变更 我这个debug字段就响应 至少我点击整个块 或者在块当中 或者鼠标悬浮 就实时查询值呀」）：
  - **悬浮 = 单查**：每次 mouseenter 都对该 locator 走一次 `resource resolve`，浮层与格子内联值随结果更新（外部 CLI/别的页面改的值，鼠标一停就是新的）；解不到如实标灰、坏链悬浮不弹陈旧浮层。
  - **点击所在块（含块头）= 整板批量重查**：控件向最近 `.blk` 挂 click 监听（卸载摘除），复用 resolve-batch 通路；与 #22 的 CLI 代理叠加后，外部改值→点块→面板显示新值，全程不重载页面。
  - 保存后 reload 的整体刷新（#21）保留——三层刷新：boot 变 / 块点击 / 格子悬浮。
  - 验证：五连全绿零削弱（unit 459/459、smoke 142/142）；真机走查 10/10（Playwright + 本机 Chrome，隔离 home 7878——7877 被 nx-kv 面板占用、serve 顺延并写 portfile，#22 机制在走查里现场自证）：CLI 改值不重载→悬浮出实时值→格子同步；再改值→点块/点块头→整板重查显示新值；点击前陈旧值可见（证明刷新不是 reload 带来的）；坏链悬浮如实标灰；console 零错误。

## 0.40.0 (2026-11-11)

**任务 #16：全局视觉改造——彻底无边框、Notion 配色令牌化。**

### Changed

- **配色令牌化**（`styles.css` `:root`，Notion 口径）：`--paper #ffffff`（主底）、`--soft #f9f8f7`（次级底：侧栏、静态容器）、`--hover #eeeceb`（悬浮/选中加深的唯一色块）、`--mid #7d7a75`（弱字色：图标、计数、旁注）、`--line/--line-strong` 对齐 rgba(55,53,47,.09/.16) 弱线量级、`--soft-2` 值并入 #eeeceb（保留变量免改引用）、`--ink` 不动。
- **弱线条表达块**：容器静止态不铺底色——`.blk` / `.panel` hover 才现出 1px 弱线轮廓（`box-shadow: inset 0 0 0 1px var(--line)`）；输入框静止态改「白底 + 1px 弱线」，hover 用线加深（不再是灰底）；原先拿 `--soft-2` 当分隔线的实线（`.tree-row`、`.source-item`、`.tp-col`、`.entry-head`、sticky-head 压边等）统一换成 `var(--line)`。
- **hover/选中底色统一**：所有带 `:hover` / `.active` / `.selected` / `.on` / `.sel` / 拖放落点语义的选择器（约 40 处，含侧栏 antd Tree 覆盖层、`.tab.active`、`.dgrp-head`/`.drow`、`.row.selected`、`.btn.ghost`、`.sn-item`、`.tree-sec/.tree-ent`、`.tf-*` 系列、`.peek-menu-row`、`.source-item.sel` 等）的 `background` 一律换成 `var(--hover)`；纯静态容器（`.sb`、`.tag`、`.group-title`、`pre.block`、`.md-preview`、`.entry-head`、`.tf-calc`、`.source-strip` 等）继续用 `--soft`。
- **antd 主题对齐**（`App.tsx` `ANTD_THEME`）：`colorTextSecondary #7d7a75`、`colorBorder rgba(55,53,47,.16)`、`colorBorderSecondary rgba(55,53,47,.09)` 与新令牌同源。
- 不变量保持：语义红 #b3261e 不动、状态用标签不用色块不动、主按钮深色填充不动；只改视觉（颜色/线/底色），DOM 结构、类名、文案、交互逻辑零改动。

## 0.39.0 (2026-11-11)

**任务 #15：条目内字段扩展正门——「＋ 添加字段」表单（指定类型/分组），替代旧的单行「直接加字段」。**

### Added

- `entry add-field`（CLI + `POST /api/entries/:ref/fields` 同源）：给**单条条目**添加扩展字段——`--key/--label/--type/--group/--value`，只落条目自身结构行（template_field_id=NULL），**条目模板字典零污染**；重复键报冲突并指路 `--set` 写值；未知类型/未知分组/ KV 条目模板都在写盘前拒绝；`--dry-run` 预览。
- 面板条目页新增「＋ 添加字段」弹窗：key / 标签 / 类型（中文名+内部 id）/ 分组（本条目模板分组下拉）/ 初值；提交后块即时出现、刷新保持。
- `serializeEntry` 输出 `entryFields`（条目自身字段定义，行优先、字典兜底）——v3 块渲染契约补齐：面板 BlockBoard 从此跟随**条目自己的结构**渲染，条目内新加的扩展字段不再只有 CLI 可见。

### Changed

- 旧「＋ 直接加字段」保留为熟手旁路，改名「字段=值 快填」，提示语更新为「按值推断类型，只落本条目」。
- 契约测试同步：dump 条目键白名单加入 `entryFields`。

### 验证

- lint / typecheck / unit **410/410**（+6 add-field 专项）/ build / smoke 137/137 全绿。
- 真机走查 14/14（Playwright + 本机 Chrome，全新隔离 home）：弹窗表单→提交→「预算」块即时出现带 3000→刷新保持→重复键报错且弹窗可继续改→快填旁路正常；发现「块渲染仍字典驱动」一处真缺陷（toast 成功但 UI 无块）→ serializeEntry 补 entryFields 修复 → 复验全绿。

## 0.38.0 (2026-11-11)

**schema v3：动态结构——条目字段写时复制（copy-on-write）。条目模板字段字典降级成模板，每个条目带自己的结构行与值行。**

### Changed

- **写时复制**：新增 `entry_fields`（条目自身字段行：key/label/type/spec/fill/position，`template_field_id` 非 NULL=出身模板、NULL=扩展字段）与 `field_data`（值逐键一行，JSON 文本，密文 blob 原样搬运）。`entries."values"` 列退役；`entry_attach` 的挂载点从 (entry_id, field_key) 收敛到 `entry_field_id`。行 id 全部确定性派生（`ef_<sha1[0:16]>` / `d_<sha1[0:16]>`，见 `db/identity.ts`），迁移搬运与运行时写入共用同一公式。
- **模板只初始化**：新建条目按字典实例化全部模板行；字典后续增删改（add-field / set-field / remove-field）**不回刷存量条目**——存量条目按自身行读写（序列化、完整度、附件反查、密文视图、导出包都看行）。
- **quickAdd 不污染字典**：`--set 新键=值` 推断出的字段只落条目自身的扩展行（bool / secretish→secret / file 等推断规则不变，落盘即密文）；`entry fields` 台账 = 字典 + 各条目扩展行（按 key 去重）。
- **`template sync` 重定义为两阶段（都只增不改）**：阶段 1 代码模板→条目模板字典（原语义）；阶段 2 条目模板字典→存量条目结构行（补缺行，position 追加）。非模板条目模板不再报错——「add-field 之后跑 sync 把新行补进条目」正是 v3 的主要用法。`fields` 表新增 `default_value` 列：sync 补的新行与新建条目没给值的键都按它落数据行（只给新行，不回刷）。
- 序列化契约不变：空值仍输出 `null`、`values` 键集与条目行一致；条目模板 ZIP 包格式不变（manifest.entries[].values 仍是逐键 map）。
- 迁移：`migrations/v3.sql`（DDL + entries/entry_attach 重建）+ `migrations/v3-apply.ts`（拆行/边重映射/unmapped 计数写 `meta.migrate_v3`）；`CURRENT_SCHEMA_VERSION=3`；v1/v2.sql 一字未动。升级前自动快照 `migrate/<ts>-pre-v2-to-v3.db` 机制不变。
- 测试同步：db-upgrade 的升级用例改为**裸 SQL 造真 v2 库**再升级（改版本号模拟旧库在 v3 下不再成立）；smoke 的存储布局探针（直读 values 列）改为 JOIN field_data——这是 schema 变化本身强制的适配；attachments 的「备用附件登记进字典」用例改为钉条目扩展行 + 字典不被污染。

## 0.37.0 (2026-11-11)

**schema v2：挂载位置收敛到「具体条目模板的具体条目的具体字段」——source 只是普通字段，附件不挂结构。**

### Changed

- 用户裁决落地：条目模板 / 条目 / 字段定义是结构定位信息，不是挂载对象——**删除 section_attach / field_attach 两张结构级边表**；`role='source'` 从 entry_attach 退役（原始资料袋里的值引用走 inline，显式挂载走 attach）。EDGE_ROLES 收敛为 `inline | attach`。
- 迁移走刚建好的版本机制：新增 `migrations/v2.sql`（重建 entry_attach：SQLite 改不了 CHECK → 建新表、整表搬运、历史 source 边落为 attach、改名补索引、DROP 两张结构表）+ `DIRECT_EDGES` 追加 1→2 + `CURRENT_SCHEMA_VERSION=2`；v1.sql 一字未动。
- `repo.ts` 全量重写只捕获/放回 entry 级显式边；测试同步：迁移器断言 9 张表、`role='source'` 必须被 CHECK 拒绝、attach 角色可插入。

### 验证

- lint / typecheck / unit 398/398 / build / smoke 137/137 全绿。
- **live 库真实升级实录**：v1→v2 由 CLI 首启触发，升级前自动快照 `migrate/20261111-162758-pre-v1-to-v2.db`（备份机制首次实战）；升级后 schema_version=2、9 表、51 条 inline 边 / 57 条目 / 55 附件记录逐项对账不变；serve(7866) API 与 CLI 双通道读取正常。
- 顺带清障：昨日遗留的旧 JSON 代码 serve（7867，store.json 已改名、再写会分叉）经授权停止。

## 0.36.0 (2026-11-11)

**底层存储从 store.json 重构为 SQLite（node:sqlite），采用「存储版本号 + 组合式迁移脚本」机制，运行时不做旧结构兼容。**

### Changed

- **存储换心**：主库 `~/nx-sk/nxsk.db`（`NX_SK_STORE_DB` 覆盖；WAL + busy_timeout）。`core/store.ts` facade 的导出 API 与 Store 对象形状**一字未动**，所有后端模块照常只通过它碰磁盘。`loadStore` = SELECT 组装（过 normalize 收口类型，不再做旧版本兼容）；`saveStore` / `mutateStore` = 单事务全量重写（代码结构留好按表增量写的缝）。
- **迁移框架**（详细参考 nx-kv 的存储版本号设计）：`meta.schema_version` 为版本判据，`db/migrations/v1.sql` 起按版本号**单向组合**执行，每支一个事务、失败回滚并中止启动；后续升级只提供新脚本（在 `migrations/index.js` 登记直接边 + 改 `CURRENT_SCHEMA_VERSION`），**绝不改已发布的 vN.sql**。缺边/降级都明确报错，不静默跳过。
- **乐观并发（rev）**：`meta.rev` 全局写计数。载入记 rev，提交时 rev 不匹配抛 BLOCKED（提示重试）——修掉 serve + CLI 双进程的 lost-update（旧版整份覆盖，后写的静默抹掉先写的）。
- **首启导入**：db 不存在且 store.json 存在 → 读 json（**有 version 没 version 都接受**，过 normalize 升到当前形状）→ 建库跑迁移 → 全量写入 → store.json 改名留证 `store.json.imported-<ts>`（不删除，沿用 corrupt 留证纪律）；损坏文件挪 `.corrupt-` 后播种；导入失败整体回滚、JSON 一字节不动并写失败日志。孤儿条目（指向不存在的条目模板）在预检就报明细，不给外键撞半套现场。
- **表结构**：templates / groups（含 `declared`：0=syncSectionGroups 自愈出的未声明分组）/ fields（type CHECK 与 FIELD_TYPES 同一份清单，单测钉住）/ entries / settings（k/v，JSON value）/ ui_state（预留，面板选择现状仍在浏览器 localStorage，不硬塞）/ meta。JSON 列（fields.spec、attachments.meta）是**保真源**，标量列是查询与约束的镜像——往返深比较不漂键存在性。
- **attachments 对齐 nx-kv v2**：kind ∈ (file/url/template/entry/field)；file 行 id = FileRecord.id **原样**（values 里嵌的引用一字不改）；url/template/entry/field 用确定性派生 id（`att_*_<sha1[0:16]>`），身份规则收敛到 `db/identity.ts` 唯一实现；dedupe_key 唯一部分索引（软删后可重新登记）；边表 entry_attach / section_attach / field_attach，**role 是边的语义不是资源属性**（inline=从 values 用现有 fileReferences 重算、attach/source=显式边跨重写保留）；删除钩子对指向已删条目/条目模板/字段的内部指针行软删（UPDATE deleted_at，行不物理删），`findDriftedPointers` 可检漂移。
- `engines.node` 升到 `>=22.13.0`（node:sqlite 免 `--experimental-sqlite` 的下限，与 nx-kv 同口径；`db/version.ts` 运行时先检查再 import，报错指得出真因）。`--store` 全局 flag 改指 DB 路径；`setting set` 返回值与面板存储页展示的 `path` 从 store.json 换成 nxsk.db。
- build 链路新增 `scripts/copy-migrations.mjs`（tsc 不拷 .sql，迁移脚本随 dist 发布）。
- **升级之前先备份**：凡「往既有库里写结构」的路径都先做库快照——版本升级（情况 C）复制 `migrate/<ts>-pre-vX-to-vY.db`，崩溃恢复补导入（情况 D）复制 `migrate/<ts>-pre-import-json.db`；复制前 `wal_checkpoint(TRUNCATE)` 保证快照含最近写入。首启导入的 JSON 原件由 `.imported-<ts>` 改名留证兜底（同一纪律）。

### Added

- 新单测 27 项（`tests/unit/db-*.test.mjs`）：迁移 runner（空库→v1、幂等、坏脚本回滚、缺边/降级、async 事务体堵死）、导入器（带/不带 version、无 json、corrupt、失败回滚 + 留证改名）、rev 冲突（并发提交第二个报 BLOCKED 且不动库）、往返保真（json→db→loadStore 与 normalize(json) 深比较；inline 边 = fileReferences 重算结果）、attachments 身份/删除钩子/漂移/dedupe 索引。
- **json 迁 db 防丢测试**（`db-import-fidelity.test.mjs`）：真实形状 fixture（分组/字段/版式/KV 条目模板/密文 blob/file+md 双载体引用/settings）逐项断言——每个条目模板/条目/分组/字段 id 在库一个不少、layout 与密文逐字节保真、附件 55→55 式对账、inline 边精确到 (entry, field_key, attachment)。**升级导致丢数据会被这组测试直接钉死**。
- **升级备份测试**（`db-upgrade.test.mjs`）：v0→v1 升级与崩溃恢复补导入两条路径都必须先留 `migrate/pre-*.db` 快照，且快照本身是可打开、含升级前数据的完整库。
- `core/store-shape.ts`：Store 形状与 normalize 从 store.ts 拆出（形状层零依赖 facade，避免 store.ts ⇄ db/* 运行时循环 import）。

### 验证

- `pnpm lint` / `pnpm typecheck` / `pnpm build` / `pnpm test:unit`（398/398）/ `pnpm test:smoke`（137/137）全绿（Node 24.18.0，Windows）。
- 冒烟里「CLI 与 HTTP 写进的是同一份数据」原样保留——serve 与 CLI 两个进程现在写的是同一个 nxsk.db，rev 校验在跨进程路径上被真实覆盖。
- **真实数据迁移实录**（2026-11-11）：live `~/nx-sk/store.json`（13 条目模板 / 57 条目 / 55 附件记录 / 42 个 AES-GCM 密文 / 1 KV 条目模板）导入 `nxsk.db` 后逐项对账全等；55 条 FileRecord → attachments(kind='file')，51 条 inline 引用边与 CLI `file list`「被条目引用 51/55」精确吻合；抽样密文 blob 逐字节一致、kid 保留、`--mask` 解密链路完好。迁移前全量备份 138 文件 / 40,039,375 字节校验一致。

## 0.35.0 (2026-11-11)

**条目模板属性管理从弹窗升级为整页编辑器：块式分组面板 + 字段拖拽，复用条目正文那套拖拽/块基础设施。**

### Added

- `modules/templates/dictEditor.tsx`：条目模板属性整页编辑器（点条目模板行「编辑」进入，替代旧弹窗）。基本属性改成 Notion 行式（名称+说明在左、控件在右）；分组 = 一块面板、字段 = 面板里的一个块。
- **拖拽逻辑**（与 blockBoard 同款 HTML5 DnD + 插入线）：拖分组标题行调整分组顺序；字段行只有 ⠿ 把手可拖，拖到某行上半/下半 = 插到它前/后，**拖进别的分组 = 挪过去**（落点分组由所在面板表达，字段行的「分组」下拉框退役）。排序走 `groups` / `fields` 的整份替换 PATCH——后端早已支持，没有新增 API。
- 面板空白区可直接投放（追加到该组末尾）；空分组面板给出「把字段拖进来」提示；未声明分组的字段仍单独成块兜底（拖回正经分组即可归位）。

### Changed

- 条目模板视图里 `saveEdit / addField / moveField / GroupRow / FieldRow / ColumnRow` 等旧弹窗代码整体迁入编辑器；保存模型不变：一次改动一次 PATCH + 立刻回读，↑↓ 按钮退役。
- 一致性测试「视图里调用的每个 /api/... 都有对应路由」改为**递归扫描整个前端目录**：API 调用拆进同级组件（如 dictEditor.tsx）也要被扫到，堵住「挪个文件名就绕过断言」的洞。

### 验证

- `pnpm lint` / `pnpm typecheck` / `pnpm build` / `pnpm test:unit`（371/371）/ `pnpm test:smoke`（137/137）全绿。
- 真机走查（Playwright + 本机 Chrome，隔离 store，21 项断言全过、无控制台报错）：整页编辑器在场、旧弹窗退役、4 块分组面板 15 个字段块、字段跨组拖拽（拖出 7→6 / 拖入 3→4）且刷新后保持、面板拖拽换序、标签失焦即 PATCH、新增/删除空分组、新增字段与确认弹窗删除、「返回条目模板」回树。

## 0.34.0 (2026-11-11)

**侧栏补上两块 Notion 基础设施：右缘拖拽线改宽 + 树节点右键菜单；侧栏已有条目时，正文不再重复显示条目列表。**

### Added

- 侧栏右缘拖拽线：按住拖动实时改宽（200–420px 夹取），松手落 localStorage（`nx-sk-sidebar-w`，与收起态一样属纯视觉偏好、不进 store）；双击恢复默认 264px；刷新/重开保持。拖动期间沿用 `body.col-resizing` 屏蔽文字选中。
- 树节点右键菜单（antd `Dropdown` trigger=contextMenu）：条目模板——打开 / 新标签页 / 复制条目模板链接 / 展开·折叠条目；条目——打开 / 新标签页 / 复制条目定位（CLI 文本，与条目视图 ⧉ 按钮同源）；工具页——打开 / 新标签页 / 复制页面链接；分组——展开·折叠。搜索态不提供展开切换（此时展开由搜索结果接管）。
- 打开条目模板时侧栏自动拉取并展开它的条目（Notion 的「子页面就在树里」），并把条目模板记入 loadedKeys 跟随 reload 刷新。
- `entryRef.ts`：条目定位文本与剪贴板复制（API 优先、被拒退回 textarea+execCommand）从条目视图抽出为共享模块，侧栏菜单与 ⧉ 按钮两处消费，文本与两条 toast 文案逐字不变。

### Changed

- 侧栏树里已有当前条目模板的条目时，正文隐藏「条目列表」列与它的拖拽线，编辑器独占正文宽度；收起侧栏（或条目尚未加载）时列表照旧出现——它是收起态下唯一的条目导航，也保住「勾选导出」的入口。

### 验证

- `pnpm lint` / `pnpm typecheck` / `pnpm build` / `pnpm test:unit`（371/371）/ `pnpm test:smoke`（137/137）全绿。
- 真机走查（Playwright + 本机 Chrome，隔离 store，23 项断言全过、无控制台报错）：拖拽加宽 264→381 并持久化、刷新保持、双击复位；条目模板/条目/工具/分组四类右键菜单项齐、折叠↔展开往返、复制条目定位出 toast；正文列表隐藏与收起态回归；右键「打开」到达设置页。

## 0.33.0 (2026-11-11)

**面板布局 Notion 化：删掉顶部头部与横排 tab，改为「左侧可收起导航树 + 面包屑 + 内容」，设置页改成左侧区块导航 + 右侧行式表单。**

### Added

- 左侧导航树（antd `Tree`）：分组 › 条目模板 › 条目三层——分组与条目模板来自原导航配置，条目在条目模板展开时懒加载（`GET /api/entries?template=`），大条目模板由树虚拟滚动兜底；侧栏顶部搜索框按标题过滤条目模板与已加载条目，命中分支自动展开；底部常驻存储路径（可点击复制）。
- 侧栏整体可收起：开关在面包屑左侧（Notion 的面板开关位），状态落 localStorage，收起后内容区独占整行。
- 面包屑栏（antd `Breadcrumb`）：「分组 › 条目模板 › 条目」三级定位，点条目模板名跳回条目模板；「刷新数据」移到这行右侧。
- 设置页重构为 Notion Preferences 结构：左侧区块导航（条目模板管理 / 默认行为 / 存储与运行 / 密钥 / 面板与 CLI / 数据迁移 / 上次读取异常），右侧无边框行式表单（名称 + 说明在左、控件在右、1px 细线分隔）；保存 / 放弃 / 重新读取与脏值提示保留在内容区顶部。
- 新增开源依赖：`antd` ^5（Tree / Breadcrumb / Input）、`@ant-design/icons` ^5（单色线性图标，替代被删的 CSS 三角与纯文字 tab）。

### Changed

- 删除 `header.top` 与 `nav.tabs`：品牌 + 版本迁到侧栏顶部，存储路径迁到侧栏底部与设置页，分组悬浮菜单（`tab-group` / `tab-menu`）整块退役——分组现在是树里的文件夹节点。
- 条目视图跟随外部选择：侧栏点同条目模板的另一条时，主区域直接切换选中（不重拉数据）。
- 附件页内部分类 tab 仍用原 `.tab` 样式，不受影响。

### 验证

- `pnpm lint` / `pnpm typecheck` / `pnpm build` / `pnpm test:smoke` / `pnpm test:unit` 全绿（见提交）。
- 真机走查（Playwright + 本机 Chrome，隔离 store）：侧栏树三层展开与懒加载、搜索过滤、收起/展开、面包屑三级显示与跳转、设置页七个区块切换与保存、附件/导出/条目模板管理各页可达、无控制台报错。

## 0.32.0 (2026-11-10)

**三态面板换成 flexlayout-react 外壳：侧边预览有真正的可拖拽分栏线，分栏宽度按面板类型记住。**

### Added

- `flexPeek`：三态（side / center / fullpage）统一交给 flexlayout-react 布局。side 形态铺满视口但外壳 `pointer-events:none`，只有右侧面板与 splitter 接收指针事件，左边条目照常可点可滚；拖拽分栏线会实时改变面板宽度，并按 `persistKey`（source / shortcut）写进 localStorage，下次沿用。
- 窄屏（<900px）下列宽默认 86vw，不再缩成一条缝；center 形态改为响应式固定框（`min(1100px, 92vw) × min(820px, 86vh)`）。
- `types/flexlayout-react.d.ts`：flexlayout-react 0.8.x 的类型入口内部是无扩展名相对导入，nodenext 下解析不到，补一份只覆盖本项目用法的本地声明（沿用 react-grid-layout 的做法）。

### Changed

- 快捷键字段的详细面板仍默认整页；可在「打开方式」菜单里切到侧边预览（现在带拽线）或居中预览。

### 验证

- `pnpm lint` / `pnpm typecheck` / `pnpm build` / `pnpm test:smoke`（137 项）/ `pnpm test:unit`（371 项）全绿。
- 真机走查（Playwright + 本机 Chrome，隔离 store）：来源面板默认 side 且有 1 条 splitter；拖拽 160px 后面板 544→704，刷新重开仍是 704；居中框实测 1100×808 居中；窄屏 760px 下侧栏 647px；`elementFromPoint` 验证左侧命中页面内容（不是透明遮挡层）；Esc 关闭正常。

## 0.31.3 (2026-11-10)

**快捷键面板：说明允许留空、分组与条目的 `createdAt` / `updatedAt` 与参考实现一致，修掉「加不进去 / 存不下来」。**

### Fixed

- 「+ 新增快捷键」在说明留空时被静默丢弃：`addShortcut` 里多了 `if (!desc) return`。参考实现只 trim 不校验，列表把空说明显示成「未填写」，现已对齐。
- 存储层 `normalizeShortcutGroups` 对空说明直接抛「缺少 description」，导致新增空说明后保存整条条目失败；现在空说明按 `''` 落盘。
- 分组不再丢时间戳：新建分组写 `createdAt` / `updatedAt`，增删改同组快捷键时刷新 `updatedAt`；导入的条目补 `createdAt`，追加到的分组刷新 `updatedAt`。存储结构因此与参考 `useShortcuts` 落盘一致。

## 0.31.2 (2026-11-10)

**README：快速开始补上「没有 nx-sk 命令时用 `node bin/nx-sk.mjs serve`」。**

### Changed

- 开头代码块从只有 `nx-sk serve` 改为同时给出仓库内直跑命令，并把「全局 bin 目录可能不在 PATH 上」的指向补在下面。
  之前这段说明只放在「开发」一节末尾，首次安装的人看不到，容易卡在 command not found。

## 0.31.1 (2026-11-10)

**开发脚本 `scripts/link-local.mjs`：`--auto` 跳过时补上可照做的下一步，并报告残留安装清单。npm 包内容与 0.31.0 相同（`scripts/` 不在发布清单里）。**

### Fixed

- `pnpm build` 的 `--auto` 在 PATH 上没有现成 `nx-sk` 时只打印「跳过」，用户无从得知下一步（误以为 build 坏了）。
  现在补充三条可执行指引：`pnpm run link:local`、`npm i -g nx-sk`、`node bin/nx-sk.mjs serve`（不改 PATH 的临时用法）。
- 上次 `unlink` 半途失败留下的 `~/nx-sk/dev/install.json`（记录的文件已不在）此前静默存在；`--auto` 现在会检测并提示用 `pnpm run unlink:local` 清理。

### 说明

- `--auto` 的语义不变：只覆盖 PATH 上现成的落点，**不新建目录、不改 PATH**——CI 与全新机器上跑 build 必须无副作用。
  要拿到 `nx-sk` 命令仍走 `pnpm run link:local` 或全局安装，`--auto` 只负责「已有落点时让它指向本仓库」。

## 0.31.0 (2026-11-10)

**`shortcut` 字段详情面板按参考实现 `shortcut-library` 一比一复刻（分组目录 / 表格 / ANSI 104 键 / 热力全屏 / 组合键录入同构），补齐 TOML 导入；并修复 store 首次读取不落盘导致的保存 404。**

### Added

- **详情面板**：侧栏分组增删改与条数、组合键/条件/说明表格与冲突标记、行悬浮联动键盘高亮与 tooltip、
  键位悬浮/长按/双击弹层、可拖拽侧栏宽度与键盘预览高度、全屏热力键盘（缩放/平移/图例）。
  `side/center/fullpage` 三态沿用 `peek` 外壳，默认 fullpage。
- **组合键录入弹层**：修饰键累积、Backspace 撤销、Esc 取消、Enter 确认，支持可选激活条件。
- **TOML 导入**：顶栏「导入」提供粘贴/文件两页，解析预览、格式说明与错误汇总；同名分组追加、新分组创建。
- **回归测试**：store 文件不存在时首次读取即落盘、重复读取 id 稳定。

### Changed

- `shortcut` 字段折叠条只报组数/条数（`N 组 · M 条`），详细内容进面板。
- 键盘预览默认高度 200px、键单位 44px，与参考实现一致；空间不足时按参考设计滚动。
- 删除旧本地键盘图 `shortcutKeys.ts` 与 `styles.css` 中对应的面板样式。

### Fixed

- store 文件不存在时只在内存播种，每次请求重新生成随机 id，前端保存 PATCH 旧 id 返回 404。

### 说明

- 参考实现中由宿主注入的登录与保存模式设置未移植：nx-sk 没有账号体系与服务端保存模式，面板其余部分
  与参考逐行对齐。三态窄宽下的取舍与验证边界已写入 `docs/behavior-parity.md`。

## 0.30.0 (2026-11-10)

**`peek` 头部换成 Notion「打开方式」菜单（像素对照、键盘可达），补 `#/<条目模板>?entry=<id>` 深链与默认视图；补齐 `#5` 遗留的列表计数与全屏空白。**

### Added

- **「打开方式」菜单**：侧边预览 / 居中预览 / 整页 / 新标签页 / 编辑默认视图（二级菜单）。
  行高 32px、菜单宽 216px、图标 16px、勾选在右缘、分隔线、悬停/选中态均按 Notion 截图量取；
  支持 ↑↓/Home/End、→ 进二级、← 退二级、Esc 只关菜单、点外部关闭，关闭后焦点回触发按钮。
- **默认视图持久化**：「编辑默认视图」写入 `localStorage['nx-sk-peek-default:<source|shortcut>']`，
  重载后按该形态打开；隐私模式写盘失败不影响当前切换。
- **条目深链**：`#/<条目模板>?entry=<id>` 直接选中该条；选中条目时地址栏同步 `?entry=`（仅当地址已在
  该条目模板，兜底条目模板仍不补 hash）。菜单的「新标签页」用这个地址打开。
- **条目列表 shortcut 计数**：列表行显示 `N 组 · M 条`（title 带字段名），补上 0.29.0 只做在折叠条/面板里的遗漏。

### Changed

- 三态从并排按钮改为单个「打开方式」触发按钮 + 菜单；side/center/fullpage 的面板尺寸、遮罩、
  焦点陷阱与 reduced-motion 行为不变。
- fullpage/center 的键盘图区接管剩余高度并垂直居中，不再在底部单侧留大片空白。
- side 表格最小宽度 420 → 400px，留 20px 容差，字体/缩放变化不再立刻出横向滚动条。

### Fixed

- `shortcut` 面板的「新标签页」拿不到 `sectionId/entryId` 而缺失。
- 悬停展开二级菜单后再点父项会把它关掉（hover 开 + click 切换冲突）。
- 静态菜单多了 Notion 截图里没有的二级箭头（改为悬停/聚焦时显示）。

### 说明

- side 下隐藏键盘导航列是有意取舍：46vw 减去分组目录后只剩 ~421px，保留 150px 导航列会让长键名逐字换行。
  原因与验证边界（仅 Chromium）已写入 `docs/behavior-parity.md` §0.30.0。

## 0.29.0 (2026-11-10)

**新增 `shortcut` 字段与 `peek` 三态外壳；`source` 迁到同一外壳。三种形态、焦点与 reduced-motion 均经真实浏览器走查（57 项断言全过，控制台/网络 0 错误）。**

### Added

- **快捷键字段（`shortcut`）**：值按「组 → 条目 → 按键」三层存；折叠条只报组数/条数，
  点「详细」打开键位面板（默认全屏，可切侧边/居中）——左侧分组目录、右侧说明表、底部键盘图，
  录入时直接按组合键、悬停条目点亮对应键。`combo` 存 `KeyboardEvent.code`，写入接受
  `"Ctrl+R"` / `["Ctrl","R"]` / `[{code,label}]` 三种写法。
- **`peek` 三态外壳**：同一份内容可在 side / center / fullpage 之间切换。center/fullpage 补遮罩、
  `aria-modal`、焦点陷阱、Esc 关闭与 reduced-motion；side 保持原右侧栏的宽度、断点与动画不变。

### Changed

- 原始资料（`source`）迁移到 `peek` 外壳：默认仍是原来的右侧栏，视觉与交互不变，新增三态切换按钮。

### 说明

- 走查修掉三处问题：三态选择器与 JSX 类名不一致导致面板尺寸/定位全部失效；点遮罩关闭后焦点掉到
  `body`（现先 `preventDefault` 再关）；窄栏下快捷键表格逐字换行、全屏下表格与键盘图之间留大片空洞。

## 0.28.0 (2026-11-10)

**全量 TypeScript 化：后端与前端源码统一为 `.ts/.tsx`；字段与模块改为注册表驱动。对外行为不变。**

### Changed

- **源码全量 TypeScript**：`src/**` 不再有 `.js/.jsx`；`pnpm build` 先用 `tsc -p tsconfig.build.json`
  产出 `dist/**/*.js`（`.ts` 导入后缀在 emit 时改写），再把面板构建到 `dist/web/public`。
- **字段收敛为穷举注册表**：服务端 `FIELD_BEHAVIOR` / `FIELD_SEAL`、前端 `FIELD_CONTROLS`
  都是 `Record<FieldType, …>`；`FIELD_TYPES` 加一项而漏实现/漏控件，会直接编译失败。
- **模块「目录即声明」**：`src/modules/<id>/index.ts` 自动装载，新增模块不再需要改注册表与 eslint 清单。
- **前端只消费 `shared`**：类型与零依赖纯函数从 `src/shared/**` 引入，eslint 边界规则覆盖 `.ts/.tsx`，
  继续拦住 `import '../../core/**'` 与 `import '../../modules/**'`。

### Fixed

- **导出 ZIP 时表格的敏感列按列定义解密**：此前 `plainValues` 只处理 `entrylist`，含敏感列的表格会带密文出包，
  换机器后永久不可解（独立提交 `fc4b9e2`）。

### 说明

- 命令、HTTP 响应形状、面板文案与交互、`store.json` 格式均未变化；`engines.node` 仍是 `>=18.17`。
- 贡献者：单测直接执行 `.ts` 需要 Node `>=22.18`；改了后端源码要重新 `pnpm build`。

## 0.27.0 (2026-11-08)

**表格字段重做：列头 ⋮ 属性菜单、行列都有抓手、去掉了那一整块「列设置」表单。**

原来的表格能用，但长得像后台配置页：表格下面铺着一整块「列设置」，一列一行、七八个输入框
（key / 名称 / 类型 / 汇总 / 单位 / 默认值 / 密文 / ←→×），而行与列的操作散在两端。
这一版按 Notion 数据库的手感重排：**表头就是属性入口，操作都收在 hover 里，静止时这页只有数据**。

### Changed

- **列头 ⋮ 打开属性菜单**：列名 / 类型（含「计算列（JS）」）/ key / 单位 / 默认值 / 表尾统计 / 密文 /
  下拉选项 / 公式，以及左移右移、左右插入、复制属性、删除属性。弹层按锚点定位，空间不够自动翻到上方。
- **表头末尾 `＋`**：加列的入口长在列该长的位置；原来底栏那个「＋ 添加列」只在空表时出现。
- **行抓手挪到左侧沟槽**：静止显示行号，hover 变成 `⋮`（在上/下方插入、复制、删除）+ `⠿`（拖动排序）。
  原来行操作挤在行尾 78px 的操作列里,现在表格右侧干净了。
- **表尾「新建一行」**：加行不用回工具栏；回车在最后一格仍然能续行。
- **质感**：格子不再是「描边输入框」——无边框、无底色，只有 1px 网格线；hover 整行浮起，
  focus 才在格子里显一圈极淡边界。表头小字灰色、计算列浅底、统计行加粗、数字等宽右对齐。
- 删掉了整块「列设置」面板（`.tf-cols` / `.tf-colrow`），列定义现在只在列头弹层里改。

### Fixed

- **勾选列被撑成一整格黑块**：复选框套了给文本框用的 `.tf-input`（width/height 100%），
  现在单独用 `.tf-check`（15px）。
- **弹层跑到屏幕左上角**：行/列的 `⋮` 原本用 `display:none` 藏在 hover 里，键盘或脚本点开时
  `getBoundingClientRect()` 全是 0。改成「常驻布局 + opacity 切换」，行号绝对定位叠在同一格上。

## 0.26.0 (2026-11-08)

**原始资料（`source`）改成真正的侧边栏；块头 / 面板标题整行都能拖。**

它本来就有 master-detail 的骨架（左清单 / 右正文），但外面套的是「全屏遮罩 + 模态 dialog」：
打开时整页被压暗、还被块的 `overflow: hidden` 裁掉一角——整理素材时看不见原文，
而「整理」恰恰要求两边对着看。

### Changed

- `SourceDrawer` 用 `createPortal` 挂到 `document.body`，定位改为**窗口右侧通栏**
  （`position: fixed`，宽 `min(720px, 46vw)`，窄屏 94vw），带一条柔和投影与轻微的滑入动画。
- **去掉遮罩与 `aria-modal`**：改成 `role="complementary"`，左边条目仍然可读、可滚；
  关闭走「关闭」按钮 / `Esc`（焦点仍然归还折叠条）。
- 层级排好：侧边栏 45 < 弹窗 50，toast 提到 70（不会被侧边栏盖住）。
- **块头、面板标题行整条都是抓手**（不再只靠那个 10px 的 `⠿`）：hover 给浅底、`⠿` 平时淡显
  hover 变实、光标 `cursor: grab`——三件事一起说「这行能拖」。块体（输入区）仍然不能拖，
  否则选词会变成搬块；面板行内按钮也不会触发拖动。

### Fixed

- **拖块不再「卡手」：改成插入式排序**（用户反馈「只能显示在可以显示的位置」）。
  网格里全宽块只有 `x=0` 一个落点、半宽块只有两个，用引擎的自由拖拽时块只能在「合法格」
  之间跳，还会被纵向压实实时吸回去——拖到哪儿都不对。现在：
  - 拖动只表达**顺序**：拖到某块的上/下半，出现一条 2px 插入线（与表格搬行同一套语义），
    松手按新顺序重新铺格（`repackBlocks`，**保留每块原来的宽度**）。
  - 宽度仍是独立自由度：拖块的左右边缘改宽，所以「单列变多列」照旧成立。
  - 拖动过程中不再有实时重排（引擎的 drag 已关掉），落点所见即所得。
- **「拖拽有点难触发」的真因**：上一版把 `Block` 组件直接当成网格的子元素，而
  `react-grid-layout` 靠 `cloneElement` + `ref` 给子元素注入定位与拖拽手柄——函数组件接不住
  ref，按下时抛 `<DraggableCore> not mounted on DragStart`，拖动因此在 mousedown 就断了。
  现在子元素回到原生 `div`（`.blk-cell`），块放在里面。

## 0.25.0 (2026-11-08)

**正文改成「按内容长」的文档：md 有多长就多高，界面去掉边框，读的内容回到第一眼。**

上一版把正文块化了，但块高是固定的：md 正文被塞进一个 220px 的框里滚动——那还是「面板」的思路，
不是「读文档」的思路。这一版把高度的决定权还给内容，并顺手把视觉收干净。

### Changed

- **块高由内容决定**：行高压到 8px 一档，用 `ResizeObserver` 量块里的内容（md 正文、附件列表、
  清单/表格、自动增高的 textarea），显示高度 = max(存储的最小高, 内容高度)。内容删掉就缩回最小高。
  - 存的 `h` 因此变成**最小高**：版式 JSON 描述「这个条目模板怎么排」，不是「这一条内容有多高」——
    后者每条记录都不一样，不该落盘（视图期算出来的高度会在回写时剥掉）。
  - **只保留左右缩放手柄**：高度既然跟内容走，再叠一个手动高度只会互相打架（拖宽 → 内容重排 → 高度自己跟）。
- **md 正文不再限高滚动**：`.md-preview` 去掉 `max-height: 340px / 560px`，阅读态连灰底也去掉，
  正文直接落在页面上；工具行（字数 / 图片数 / 编辑）退到 hover 才出现。
- **无边框**：新增 `--line`（rgba 8.5%）代替原来的实色分隔线；块与面板去掉边框与底色，
  靠留白与字号分层；把手、字段 key、面板操作平时不出现，hover / 聚焦才浮出。
- **现代控件**：输入框改成「无边框 + 浅底，focus 才显边界」；按钮/标签去掉浮雕投影，改为平色块 + hover 加深；
  顶部 tab 扁平化（选中只加深底色）；浮层统一一层柔和投影。
- **阅读优先的排版**：条目名抬到标题级（16px / 600，仍是就地可改的输入）；
  「＋ 直接加字段」收成折叠项，不再常驻一行；块内正文字号 13px（工具条仍是 12px）。

### Notes

- 版式 JSON 的 `h` 语义变了（最小高 / 8px 一档），但**结构与读写口径不变**：
  `template get --json` / `template update --layout` 照旧；老版式读进来会被夹到最小高，
  视觉上相当于「内容多长就多长」，不需要迁移脚本。
- 全局样式改动波及所有页面（条目 / 条目模板 / 附件 / 导出 / 设置），逐页截图确认过没有退化。

## 0.24.0 (2026-11-08)

**条目正文块逻辑化：一个分组 = 一块面板，一个字段 = 面板里的一个块——能拖、能并排、窄屏自动折列。**

过去正文是「分组小标题 + 自动填充的字段矩阵」：顺序由字段字典决定，想把「岗位」挪到「公司名称」
右边、想让两块并排、想让长文独占一整行，都只能去改字段字典。现在**版式是独立的一份 JSON**
（`template.layout`），拖动即改、自动落盘，与「字段值」是两条保存链——拖一下版式不会把没填完的值一起提交。

### Added

- **块面板**：每组一块面板，面板里每个字段一个块（块头 = 标签 + 密文/填写策略标签 + 字段 key）。
  底层用 `react-grid-layout`（MIT）做网格引擎：拖块头 `⠿` 搬块、拖右下角改宽高、单列变多列、
  窄屏按断点自动折成一列。碰撞 / 回弹 / 折行都交给引擎，**不自己实现面板引擎**——
  这一层最容易出错，也最没有复用价值。
- **版式单独存**（`template.layout`）：
  `{v, mode, panels[], groups{分组:{collapsed, layouts{断点:[{i,x,y,w,h}]}}}}`。面板顺序、折叠态、
  每个块的位置/宽度/高度都在里面，`i` 就是字段 key；坐标是列单位（lg 12 / md 10 / sm 6 / xs 4 / xxs 2）。
- **结构变了版式自愈**（幂等，读写两条路都过一遍）：删字段 → 对应块消失且不留空位；加字段 →
  接到该组最底部（不插队打散已排好的版式）；删分组整块移除、新分组接末尾。
  没存过版式 = 按默认编排铺一遍（窄字段半列、宽字段整行、窄屏单列）。
- **CLI 对等**：`template get --json` 带出**已按当前字段对齐**的 `layout`；
  `template update --layout @layout.json` 整体写版式、`--clear-layout` 回到默认编排。
  端到端冒烟把「面板走的那条 HTTP PATCH」与 CLI 两头都钉住了。
- **落位吸附**：半宽的块从「缝上」（x=3 这种）吸附到 0 / 6 这类档位，两块并排才齐；
  用户特意拉的自由宽度（除不尽列数，如 5 列）保持原样，不被「自动摆正」。
- **表单视图**：一键切回单列流式（长文 `md` / 表格字段多时更好读），版式保留、切回来即恢复。

### Notes

- 新增依赖 `react-grid-layout@^2.3.0`（含 `react-draggable` / `react-resizable`）；构建产物 +约 105KB gzip
  在条目视图的懒加载分片里，首屏不受影响。
- 版式**不影响**条目值、完整度与 CLI 读写口径；老 store 没有 `layout` 也能直接用（读一次就按默认编排渲染）。

## 0.23.1 (2026-11-05)

### Added

- **`skill install --all`：一次装齐 `assets/` 下全部 skill，且直接覆盖**。范围取目录
  扫描（事实源 `assets/<x>/SKILL.md`），不依赖分组表；覆盖隐式生效，不用再补 `--force`。
  与 `[name]` 互斥；`--mode symlink` / `--dry-run` 对整批同样适用。

## 0.23.0 (2026-10-31)

**条目模板结构在面板里可自己搭了：分组能增删改序，字段能改名 / 换组 / 换类型 / 换位置。**

过去面板只能「加字段」，连建一个分组都要回 CLI 或换模板——于是「这个条目模板长什么样」
这件事实际上只有命令行能控制，面板就不是控制面板。这次把结构的四个分组操作与两个字段操作
做成 action（面板与 CLI 同一份），面板「编辑条目模板」里直接可改。

### Added

- **分组骨架**：`template update --add-group / --rename-group / --move-group / --remove-group`。
  改名可以**连 id 一起换**（组里字段的 `group` 引用跟着改，不会整组从表单里消失）。
  三条规矩全是**拦下来**而不是悄悄做：id 重复报 `CONFLICT`（不覆盖同名分组）、
  **非空分组不给删**（报 `BLOCKED` 并列出是哪几个字段）、内置「原始资料」分组不给删。
- **字段级改动**：`template update --set-field`（标签 / 类型 / 分组 / 提示 / 必填策略）
  与 `--move-field`（在自己分组内上下挪）。**key 不可改**——值按 key 存在条目里，
  改 key 等于让已有值读不出来；要换就新增字段再搬值。
- **面板**：「编辑条目模板」弹窗里两块——「分组」（id / 名字就地改、↑↓ 换序、空组才能删）
  与「字段字典」（每行可改标签 / 类型 / 分组 / 提示 / 必填策略，组内 ↑↓，删除）。
  一次改动一次落盘（每次改动都要过后端校验，出错时知道是哪一步），改完立刻回读。
  清单类字段（`entrylist` / `table`）的**类型置灰**：列是字段自己的结构，
  就地换类型等于换一个字段——要建就在「新增字段」里连列一起建。
- 每次改动都把**新旧值**打进输出（`字段 phone：分组 contact → reach`），
  不再只说「已更新条目模板 job：fields」——那种输出改错了没法回溯。

- **表格 / 清单：行与列都能拖**（Notion 那种手感）：拖**表头**搬列、拖行尾的 ⠿ 搬行，
  松手前一条**插入线**告诉你落在哪（只高亮整行说不清「会插到哪」）。排序算法单独一个
  `reorderAt`（插入位语义，有单测）——差一的表现是「拖到第二行结果跑到第三行」。
  整行不做 `draggable`：那会跟单元格里选文本打架，把手是唯一的拖拽入口。
  ↑↓ / ←→ 保留但**悬停才浮出**，行内操作键统一收成 16px 小图标键（密集表里的按钮
  不该抢内容的注意力）；entrylist 那颗「正常大小的删除按钮」也换成了小图标键。

## 0.22.0 (2026-10-31)

**原始资料的 text 底层改为 markdown：图片内嵌在正文里，图文不再分家。**

聊天记录是图文混排的——把文字存成一条、图存成另一个附件条目，等于把一段话拆得没头没尾。
所以 `text` 直接以 markdown 为底层：`![说明](f_xxx)` 内嵌附件库的图、`![说明](https://…)` 直接外链，
正文照旧原样存（面板上的修改是人显式点了「编辑」）。

### Added

- **抽屉收集即排版**：粘贴框变成 markdown 收集器——图片直接 **Ctrl+V** 或**拖进编辑器**（自动上传
  附件库并在光标处插入引用）、「插入图片」按钮选文件；图片内嵌显示，其它文件以可点链接内嵌。
  拖拽两条路语义不同：拖**编辑器** = 插进正文，拖**左栏清单** = 入袋成附件条目。
- **text 条目可显式编辑**：正文面板加「编辑 / 保存修改」（就地更新——是人点的保存，
  「原文不改写」的纪律不破）；正文渲染走与 md 字段同一台机器（图片解析 / 外链 / 点击放大 / 任务勾选）。
- 导出/导入：资料袋正文里内嵌的图片引用计入**引用扫描**（随包带走）并在导入时**重映射**到新库 id
  （`sourceImageIds` 一处实现，打包与完整性检查共用）。
- CLI：`source get` 的 text 用 `rewriteMdImages` 还原成 `[图片: 说明] 本地路径`（外链标注「外链」）；
  标题推断与摘要压掉图片语法（`![截图](f_x)` 不再当标题、摘要里是 `[图: 说明]`）。

### Compatibility

- **老数据不用迁移**：普通文字本来就是合法 markdown（段落 + 换行），渲染层无缝接管；
  `--set source='随手记'`、`source add --text` 的用法全部不变。

## 0.21.0 (2026-10-30)

**条目有了块正文（`entry.body`）；条目模板有了数据库视图（`template.views`）。**

块是「递归的内容单元」，视图是「同一批数据的多种投影」。两者都**只加可选键**，
老 store 一个字节不用改；反方向的降级被显式拦住（见 Changed）。

### Added

- **块正文**：`entry.body: Block[]`，七种叶块（段落 / 标题 / 图文 / 表格 / 清单 / 附件 / 密钥）
  与两种容器块（内嵌条目模板 `template` / 分栏 `column`，容器块的编辑随下一版）。
  - CLI：`entry block add | update | move | remove | remove-many`、`entry body <ref> [--mask]`；
    HTTP 同名路由，**一条 action 双端**（面板与 CLI 走同一份 service）。
  - 详细页下半部分是块面板：双击编辑文本块、表格块复用表格字段的同一台机器（公式/统计照旧）、
    密钥块与 secret 字段同一条 AES-256-GCM 路径，打码态**只读**（把星号写回去等于把星号存成密钥）。
  - 块随导出包往返；file 块里的附件 id 计入引用扫描（`file cleanup` 不会误删）；
    md 块里的贴图随包重映射。
- **数据库视图**：`template.views` / `template.defaultView`。
  - CLI：`template view list | add | update | remove | set-default`（HTTP 同名路由）。
  - **缺省视图是推断的、不落盘**：非 KV 条目模板给「表格 / 精简 / 看板」，KV 条目模板给「KV」；
    第一次改视图才固化（并把当时生效的那套一起写进去，chips 不会凭空消失）。
  - 投影只存 `key/width/hidden`，标签与类型回查字段字典；引用的字段被删 → 列还在，
    表头写「已删字段」、单元格「—」（不炸、也不静默消失）。
  - 面板：条目模板页顶部视图 chips + 表格视图（横向投影，密文列在表格里一律打码）。
    看板**渲染**随下一版（配置与 action 已可用）。

### Changed

- **`STORE_VERSION` 3 → 4**。只加可选键、无迁移函数；但**老版本读 v4 store 后写入会被拒**
  （`BLOCKED`：「store 由更新版本的 nx-sk 写入」）。不拦的话，老版本的白名单归一会把
  `body` / `views` 静默抹掉，且版本号相同、无从警告。
- **导出包 `formatVersion` 1 → 2**（包里多了 `entries[].body` 与 `template.views`）。
  老版本读到新包会明确报「版本过新，请先升级」，而不是把两个键静默丢掉。
  导入时视图只在「新建条目模板」或「目标没配过视图」时应用——目标已有视图说明用户自己配过，不覆盖。

### Fixed

- **表格字段的敏感列导出为明文**（0.19 起的老缺陷）：`plainValues` 没有 table 分支，
  导出包里是密文 blob，跨机器导入永远解不开。现在与其它敏感字段同一口径（包里明文，保护靠口令）。
- 块面板在 `bootstrap` 后渲染崩溃（注释与函数声明粘连导致 TDZ）。

## 0.20.0 (2026-10-30)

**条目模板管理重构成树；初始化不再播种一堆场景条目模板，改播一个「字段样例」说明书。**

### Added

- **条目模板管理 = 条目模板 → 条目的树**（`template tree`，HTTP `GET /api/templates/tree`）：
  可展开/收起（展开态记在面板设置里）、**多选 / 全选**（勾条目模板 = 连条目一起，条目可单独勾）、
  **批量删除**（`template remove-many` / `entry remove-many`，HTTP 同名 POST 路由）——
  精确到条目，删条目模板等同删文件夹（连带条目，需显式确认）；找不到的跳过并报告（status: partial），
  一个都找不到才报错。条目模板多时的搜索：条目模板命中整棵留下，只有条目命中时只留命中的并临时展开。
- **初始化只播种一个「字段样例」条目模板**（`demo` 模板，连一条示例条目一起）：
  标量字段（文本/数字/是否/下拉/日期/标签）、组合字段（结构清单 + 表格：计算列与表尾统计）、
  富内容（图文 / 附件 / 密钥）各来一份，外加自带的「原始资料」袋——
  第一屏是说明书，不是别人的表格。求职 / 密钥 / 项目那 6 个场景模板仍是模板（`template add --preset`）。
- **没有 KV 条目模板时第一次 `key set` 自动补建**（与 `template add secret --preset secret` 同形状；
  读命令不建）。播种不再自带密钥条目模板后，`key set` 的「我要存」不该被「先建条目模板」挡住。

### Changed

- `settings.defaultSection` 缺省从 `job` 改为 `demo`（指向播种的那个条目模板）。
- 面板「条目模板」页整页重构：平铺列表 → 树 + 批量条 + 搜索；存量用户的 store 不受影响
  （播种只发生在「store 文件不存在」时，文件在、条目模板为空依旧不复活）。

## 0.19.0 (2026-10-30)

**新字段类型 `table`：结构写在数据里的表单表格。**

`entrylist` 是「变长的几列文本」；`table` 是它的进阶形态——每格有类型（勾选 / 下拉 / 数字 /
日期），带**计算列**与**表尾统计**。关键差别不在功能多少，在**结构归谁**：
`table` 的列定义、行、公式、统计配置全部存在**条目值里**，不在条目模板字典里。
因此「这一条想多一列」不必改 schema，也不会波及同条目模板的其它条目；
面板上直接加列 / 改类型 / 写公式，改完就是这份数据的一部分。

### Added

- **`type: 'table'` 表格字段**（`src/shared/table.js` 为计算内核，前后端同一份实现）：
  - 值是一份**自描述文档**：`{v, columns, rows, totals?, summary?}`。三种输入都认——
    行数组（列取字段的「初始列」或从行推断）、文档本身、以及它们的 JSON 串。
  - 列有类型：`text / textarea / number / bool / select / date / month / tags`；
    给 `formula` 就是**计算列**（不落盘，读时现算）；`sensitive: true` 的列密文落盘。
  - 公式是 **JS 表达式**（不发明语法），只包成 `return ( … )`：列 key 与**中文列名**
    都能当变量，`row` 取原值、`rows` 取整表、`col("列名")` 取一列；
    `sum / avg / min / max / count / countTrue / distinct / median / pct / round / isBlank …`
    与 `Math`、`JSON` 等内建可用。求值作用域用 `with` + Proxy 封死，`window / process / fetch` 取不到。
  - **统计两层**：列上的 `total` 决定表尾那一格（数字默认求和、勾选默认计是，
    多种统计方式自动分组成「合计 / 平均…」多行）；整表表达式写在数据的 `totals` 里
    （如完成率 `pct(countTrue(col("done")), n)`）。统计不落盘，读时现算。
  - 错误停在能看懂的那一层：「不存在的名字『qty』，可用的名字：a、b…」、
    「计算列只能引用它前面的列」、「结果不是有限数字（除以 0）」——不吐 NaN。
  - 新命令 `nx-sk entry table <条目> --field <表格字段>`（HTTP `GET /api/tables/:ref`）：
    只读地印出表头 / 数据 / 计算列 / 合计 / 公式报错。
  - 面板：`tableField.jsx` 的表格控件——勾选框 / 下拉框 / 数字 / 日期就地编辑，
    回车换下一行、Alt+↑↓ 跳上下格、行可上下移与删除；「列设置」里加列 / 改类型 /
    写公式 / 指定统计方式 / 默认值 / 左右移 / 删列（连值一起删，改 key 会搬值）。
    条目模板编辑页新增字段时可直接配初始列。
  - **写入即体检**：每条公式在保存前用一行空值当探针跑一遍，只拦**与数据无关**的错
    （语法错 / 名字解析不到 / 结果不是单值），除零这类「这条数据不巧」留到渲染时逐格报。
    列、行、默认值、下拉候选、`total`、`totals` 全走同一条校验，面板与 CLI 共用。
  - 列可以带 `default`（新增行时的初值，按类型强转；`0` / `false` 都合法）。
  - 新 reference `assets/nx-sk/references/15-special-fields.md`：值不是标量的字段
    （`table` / `entrylist` / `md` / `file` / `source` / `secret`）的形状、规矩、
    公式与统计口径、错误对照表；`10-templates-entries` 里那份表格说明改为指向它（不留两份）。

### Changed

- **空表现在是合法的**：`--set 表=` / `[]` / `{}` / `{"columns":[],"rows":[]}` 都能把表清空
  （值存 `null`）；有初始列时 `[]` 留下「列在、行空」的骨架；只有「有行却没列」才报错。
  原先「必须给列」的硬校验会把「只想清空」和「新建一张空表」一起挡掉。
- `isBlank` 与 `isStoredEmpty` 分开了：前者判完整度（有列没行的表算没填），
  后者判「值要不要输出」（骨架必须带出去，否则面板拿不到列，搭好的结构一保存就"消失"）。
- `serializeEntry` 对表格字段永远输出**自描述文档**（列跟着数据走），
  所以 `entry get` / `template dump` / 导出拿到的东西不需要再回查条目模板字典。
- `sensitiveViewer` 现在也认表格的密文列（原先只探 entrylist 的 `fields`），
  并且列存在数据里时按「任一格是密文」判定，不会再退化成「需要密钥才能解密」。
- **短值的打码占位现在也认得出**：`maskValue` 对 ≤10 字符的值返回全星（`***`），
  而老判断只认「连续 6 个星」，于是 3 位密码的打码值会被当成新密码加密存进去（无声数据损坏）。
- 空表算「未填」：`isBlank` 认 `{rows: []}`，完整度不会被一张没有行的表撑满。

### Fixed

- 表格的密文列在**打码显示**时保存：打码占位优先按打码值反查原密文（行被拖动过也能认对），
  认不出来才退回行号兜底；已知限制（两格打码值一模一样又拖了行）写进文档。
- `templates` 的「新增字段」表单里 `toast` 未定义（校验失败时会抛 ReferenceError），现按 props 传入。

## 0.18.0 (2026-10-28)

**拖拽不再闪，悬浮不再乱弹；「原始资料」袋对每个条目模板都成立。**

这一版没有新条目模板，都是「原来能用、但用起来别扭」的地方：设置页拖分组时列表自己
在动，于是闪；头部悬浮分组入口时一秒钟弹开又收起好几个；自定义条目模板丢了资料袋。

### Changed

- **头部「分组入口」的悬浮展开加了意图延迟，并且同一时刻只开一个**：原先 `mouseenter`
  立刻弹、`mouseleave` 140ms 就收，鼠标横穿导航栏去点右边的 tab 时，路过的分组会被
  顺带弹开又收起（一眼看过去就是乱闪）；各分组的展开态又各自持有，快速划过能同时
  叠出两个菜单。现在：停住 130ms 才展开（路过不算）、离开 180ms 后收起（划进菜单就撤销）、
  展开态交给 App 托管成「只开一个」、点击改为切换（触屏没有 hover，只能走这条路——
  按 `(hover: hover)` 分流，避免 tap 时合成的 mouseenter 先把菜单开掉、click 又把它关掉）。
  另加：展开时三角翻上去（只动 transform，不改布局）。
- **「原始资料」袋（`source` 字段）成为每个非 KV 条目模板自带的结构**：此前只有模板实例
  自带，自定义条目模板一旦传了 `--fields`/`--groups`（sk-needdo 的常规路径），袋就被
  整体覆盖掉了。现在内置规则收口为唯一函数 `ensureSourceBuiltin`，在 `instantiateTemplate`、
  `template add`、`normalizeSection` 三处生效——存量条目模板缺袋时读一次即自愈，
  KV 表仍不加（形状固定）。sk-needdo 文档同步改为「杂乱输入先入袋、再整理」，
  并去掉字段设计里重复的「来源」text 字段（与 `source` 键冲突）。

### Fixed

- **设置页「条目模板管理」拖拽闪屏、边缘落点乱跳**：两处根因都在「拖的时候列表自己在动」。
  - 闪屏：原先用**实时预览**（拖动中就把被拖的行挪到落点上）。行一挪，指针底下的元素
    就换了、下方容器整体位移一行（28px），`dragover` 于是算出另一个落点，再挪再算——
    自己推自己。现在拖动期间**列表静止**（被拖的那行半透明留在原地），落点用一条
    **不占布局的指示线**（2px inset 压在行边上）表达：几何恒定 → 落点只随指针单调变化，
    松手一次性提交，结果就是指示线指的位置。拖影也从 10px 的把手换成整行。
  - 边缘乱跳：容器空白处（缝隙、内边距、说明文字）原先一律判成「追加到末尾」，
    指针一进缝隙整列表就跳到队尾；现在整块容器都按**行中线**算插入位
    （`navModel.slotAt`），边缘与缝隙都归到最近的一侧。
  - 平铺区索引错位：`containerOf` 的平铺分支拿 `poolOrder`（含已归组 / 隐藏条目模板的全量顺序）
    当行号，与屏幕上第几行差好几格，落点因此偏——改为按**可见行**（`viewRows`）取索引。
  - 分组换位从「交换」改成「挪」：0 拖到 2 时中间那组上移一格，不再把 B 留在原地。
  - 顺带：拖回原位不再提示「有未保存的改动」（导航按 `sameStructure` 判脏，
    `order` 里留下的序列脚印不参与比较）。

### 测试

- `nav-model.test.mjs` 新增 5 组用例：可见行口径（`viewRows` / 平铺区落点不偏格）、
  行中线取位（`slotAt`，缝隙不跳）、结构等价（`sameStructure`，拖回原位不算脏）、
  分组「挪」而非「交换」（`moveGroupTo`）。

## 0.17.0 (2026-10-25)

**附件不再靠下拉框挑，孤儿附件能一键清，改动不用翻到页底才保存。**

三处都是「长条目模板 / 附件多了以后，原来的做法开始难受」逼出来的：

### Added

- **附件库选择面板**（字段里的 `file` 字段）：点「从附件库选…」打开的是
  **可搜索的面板**，不是原生下拉框——库里几十个附件时，下拉框根本没法挑。
  - **关键字搜索**：按名称 / 备注 / 标签过滤（Esc 关闭）；
  - **未引用优先**：没有任何条目引用的原件排在前面（刚导入还没挂上去的就在最上面），
    已被引用的排在后面并标注「已被 N 处引用」——仍然可选（同一原件可被多条条目共享）；
  - 点一行即**追加**到本字段，可连点多个；已挂上的会从列表里消失。
- **`nx-sk file cleanup`**：一键清理**未被任何条目引用**的附件（孤儿附件），
  物理原件一并删除、不可撤销。判据与附件中心的「未引用」筛选片**完全同一套**
  （`fileReferences` 为空）——两套判据会出现「筛选片里看不到、清理却删了」这种吓人的不一致。
  有 `--dry-run`（先列清单）；没有可清的返回 `skipped`（不是失败）。
  面板上：附件中心工具条「清理未引用（N）」，点了弹确认并报清数量。
- **条目表单的保存按钮固定在右上角**：有改动时表单顶栏出现「N 处改动未保存 · 保存」，
  且顶栏**吸顶**（`position: sticky`）——长条目模板滚到一半也看得见保存，不必翻到表单最底。
  底部的保存按钮保留；关标签页前会拦一下（`beforeunload`），改到一半不留神关掉不丢改动。

### Changed

- 字段里的 `file` 附件选择从原生 `<select>` 换成选择面板（原来只能在一堆选项里肉眼找）。

### 测试

- 新增用例：`file cleanup` 只删未被引用的附件，被引用的原样留下（物理文件也在），
  试运行不动台账，反复清理不伤被引用的附件。

## 0.16.0 (2026-10-23)

**凭据自动化：账号密码跟着场景走，直接渲染成配置文件。**

nx-sk 的定位从来不是「另一个密码管理器」，而是**把凭据变成能用的东西**。
这一版把这条主用途补齐：凭据不再必须绕去「密钥」条目模板，agent 可以大胆写、直接出成品配置。

### Added

- **自动登记的凭据键直接建成密文字段**：键名里出现 密码 / 口令 / 密钥 / 账号 / 帐号 /
  凭据 / token / apiKey / accessKey / secretKey / password / passphrase 等词时，
  新登记的字段就是密文字段 —— 落盘 AES-256-GCM 密文，读出来默认原文。
  于是 `--set 密码=…` 这种「一把写进去」的用法**不需要先声明 schema，也不会明文裸奔**。
  判据刻意宽松：把不是凭据的字段多加密一次只是多几行密文，反过来漏加密的代价是凭据裸奔。
- **deploy 模板自带「凭据清单」字段**（分组「凭据」）：结构清单，一行一组账号，
  密码与令牌列 `sensitive` 密文落盘。**一个场景的凭据写在那个场景的条目里**，
  不再需要为它单开一个密钥条目模板。老条目模板用 `template sync deploy` 补上。
- **结构清单的行可以用**列标签**写**（`密码` 与 `pass` 等价），与顶层 `--set` 同一口径 ——
  之前只认列 key，文档里的示例是错的，agent 按文档写就会报错。
- **渲染脚本 `assets/nx-sk/scripts/render-config.js`**：把条目里的凭据替换进模板正文的
  `${VAR}`，产出成品配置文件（compose / k8s / .env / Dockerfile）。
  跑完报「替换了哪些、哪些没解析」。固化成文件是因为**多行 `node -e` 在 Windows 终端里
  会被吃掉引号**（实测是静默不执行、退出码 0）。
- **新 ref `30-credentials`**：凭据归属哪个条目模板、多组账号怎么建清单、跨条目模板台账、
  渲染流程、安全边界与常见场景落位。SKILL.md 与 `10` / `20` / `50` 三个 ref 同步改写，
  整体口径从「怕明文」改成「**模板层与场景层分工**」。
- **随包 skill 改成「完全客户端」**：只回答「怎么用」与「东西该往哪儿放」，
  不再夹带开发侧知识。`references/00-design.md` **整篇重写**——
  从「代码分层 / action 声明 / 错误契约 / 踩坑记录」改成**用户侧的心智模型**：
  条目模板确定结构、条目确定数据、内置字段是建议清单、动态条目模板 + 动态条目、
  四个聚合点、密文边界、给 agent 的三条不变量。
  开发侧内容（分层与依赖方向、action 机制、错误契约表、实测踩坑表）**归位到仓库 README**
  的「设计取舍与踩坑记录」——装了包也用不上它，但仓库开发者需要它。
  其余 ref 里的 HTTP 路由列、源码路径也一并清掉。

### Changed

- **密钥（KV）条目模板的定位收窄为「跨场景通用的 key」**：只服务于一个场景的凭据
  （某台服务器的密码、某个平台的账号）改写进场景自己的条目。理由是凭据的寿命跟着场景 ——
  堆在一个 KV 表里，到头来只能靠键名前缀编码场景，等于把结构塞进键名。
- **`entry keys` 台账的地位明确**：它是「凭据散在各个条目模板里」的对账表 ——
  改密码、找入口、迁移机器前先跑一遍。
- skill 文档补齐了两个漏写的内置模板（`platform` / `thesis`，共 8 个），
  以及 `entrylist` 行的列标签写法。

### Fixed

- 模板里 `deploy` 的 `content` 字段提示与 `50-deploy` 的口径此前互相矛盾
  （一个说「真值放密钥条目模板」、一个说「明文密钥不写在这里」），现在统一为
  「模板正文写占位符、场景真值写凭据清单」。
- **`entry keys` 台账漏掉结构清单里的凭据**：场景凭据现在住在 entrylist 的行里
  （`creds` 清单），而台账只扫顶层字段 —— 于是「一条命令看全部凭据」恰好看不见
  放在清单里的那些。台账改为展开清单行逐格上报。

### 测试

- 新增 `tests/unit/credentials.test.mjs`：自动登记的凭据键密文落盘、读回原文、
  `--mask` 打码；不像凭据的键不误加密；清单行可用列标签写；
  deploy 模板自带凭据清单且敏感列密文。
- 新增断言「随包手册不许出现开发侧知识」（HTTP 路由 / 源码路径 / 构建工具链）——
  已做反向验证：塞进一个路由即红。开发侧内容要进随包手册前，先过这一关。

## 0.15.3 (2026-10-20)

### Changed

- **端口被占用时不再报错退出：自动复用或顺延，并把浏览器指过去**。`serve` 绑定端口
  遇到 `EADDRINUSE` 时，先探测该端口上的 `/api/bootstrap`：占用者**就是本项目的面板**
  （`app.name` 相同）就直接复用它——不再起第二个进程——并打开浏览器指向它；占用者是
  别的服务（或探测不出来）则顺延到**下一个空闲端口**起自己的面板，并打开浏览器指向新
  面板，不会把浏览器指向别人的服务。
- **跨项目统一的关闭开关 `NX_SERVE_NO_OPEN`**：设成 `1` / `true` / `yes` / `on` 时
  `serve` 完全不开浏览器（所有 nx-xx 项目共用这一个变量名）；`--no-open` 仍然只关
  当前这一次。

## 0.15.2 (2026-10-20)

### Changed

- **skill 改名：`kv-source` → `sk-source`**——与 sk-pdf / sk-needdo / sk-thesis 用同一个
  `sk-` 前缀（它们都是「教 agent 做一类事」的配套 skill，`nx-*` 前缀留给 CLI 本体）。
  已装过旧名的：`nx-sk skill install sk-source --force` 装新的，旧的目录可手动删。

## 0.15.1 (2026-10-20)

### Fixed

- **附件字段里的附件列表改成 5 行高的滚动窗口**：原先是**全部铺开**——20 个附件就把
  条目表单撑高近 1000px，填别的字段时得拖着整页上下滚。现在默认只露 5 行，
  窗口内上下滚动查看，下方标「共 N 个附件（窗口内上下滚动查看）」，需要看全时点
  「展开全部」/「收起到 5 行」。

## 0.15.0 (2026-10-20)

**原始资料袋：每个条目模板都自带一个「乱入区」**

### Added

- **毕业论文预置模板（`template add --preset thesis`）+ 随包 skill `sk-thesis`**：把信息工程学院
  2022 版撰写规范（设计开发类）做成 9 组 / 59 个字段——页面与字体硬指标、章节结构、图表与三线表、
  代码要求、参考文献（GB/T 7714-2015）、打印装订与日期红线，外加一份可直接勾选的「交稿自检」清单。
  配套 `assets/sk-thesis/templates/毕业论文模板-设计开发类.docx`：A4、页边距 2.5/2/2.5/2 cm、
  1.5 倍行距、宋体小四、标题黑体四号 / 黑体小四 / 宋体小四、三线表 1.5 磅 / 1 磅、目录域、
  分节页码（封面与目录不编、标题页起为 1），关键位置带 23 条格式批注。
  `scripts/make_thesis_template.py` 可重新生成；`references/10-format` 是数值速查，
  `20-structure` 是章节骨架与装订顺序，`30-pitfalls` 记录真实错法（一级标题加粗、
  图题「图 1」多空格、（1）用自动编号带悬挂缩进、批注未删导致 PDF 整页缩到 74%）。

- **原始资料袋（`source` 字段）：每个条目模板都自带一个的「乱入区」**——杂乱资料（邮件、截图、
  PDF 摘录、手抄的表）先**原样**收进袋子，之后由 agent 或人按条目模板字段字典整理成结构化字段。
  「先乱入、后整理」因此成立：没有这个袋子，用户只有把乱数据硬塞进结构化字段（把结构搞脏）
  或干脆不存（信息丢了）两个坏选择。
  - **面板**：条目表单底部一条折叠条「原始资料 · N 条」，点开是右侧抽屉——左清单、中正文，
    文件拖进去即入袋（同时给了「选择文件」按钮与粘贴框：WCAG 2.2 AA 要求拖拽不能是唯一入口）。
    抽屉内焦点有可见指示器（2px 描边），关闭后焦点归还折叠条。
  - **CLI**：`source list / get / add / update / remove / ensure`；`--file` 先进附件库、
    **原件保留不搬走**（「加一条资料」不该搬用户本机的文件，那是 `file add` 的语义）。
  - **双向同步**：整理完用 `source update --mapped 字段key` 给用上的资料打锚点，
    字段值也可回写进袋子留出处——「哪个字段的值来自哪条原始资料」永远反查得回来。
  - 三条纪律写进代码与文档：**原文不改写**、**不确定就留空**、**敏感内容不进袋**（袋是明文的，
    密码走「密钥」条目模板或 `sensitive` 字段）；袋**不计完整度**（暂存区不是「该填的格子」）。
  - 新条目模板（模板或自定义）都自带这个字段；老条目模板用 `nx-sk source ensure` 一次补齐。
- **`sk-source` skill**（随包分发，`nx-sk skill install sk-source`）：讲透「原始资料 ↔ 字段」
  的双向同步、映射表纪律（把握不足就不写）、以及各种文件（PDF/截图/邮件/表格）怎么进袋。

### Fixed

- **数组型 flag 的逗号没被切开**：`--unset a,b`、`--tags a,b` 会把整串当成**一个**值
  （CLI 解析层把 array flag 收成数组，而强转那一步见数组就跳过了切分）——
  `--unset a,b` 直接报「没有字段: a,b」。现在每个元素都再按逗号切一次。

## 0.14.0 (2026-10-19)

**统一列表机制：跨条目模板关键 key 台账 + 容器平台字段模板 + 结构清单**

### Added

- **关键 key 台账（`nx-sk entry keys [--reveal]`）**：跨条目模板聚合 链接 / 账号 / 密码 / 镜像 / token 等
  关键字段统一列表——不管是 job/school 还是自己手搓的「容器平台」条目模板里的 accessUrl / account /
  password 字段，全部进同一张台账。值默认打码（链接类保留原文便于点击；账号/密码/token 一律掩码）；
  `--reveal` 出明文（密文字段走解密）。给 agent 一句「把川农控制台链接和账号密码贴出来」就能直接拿到。
- **容器平台模板（`nx-sk template add --preset platform`）**：一个平台（KubeSphere / Rancher / 自建 k8s…）
  一个条目，字段：基本信息（平台名/提供方/环境）/ 访问凭据（控制台链接/账号/密码[密文]）/ 镜像与部署
  （项目命名空间/仓库/镜像名/部署清单附件）/ 网络入口（应用入口链接）/ 备注。
  配合 `entry keys` 把分散在每个平台条目里的链接/账号/密码自动汇总成台账。
- **条目页左右栏可拖宽**：条目列表 ↔ 内容之间加了分隔把手（骑在原 14px 间隙上，间距节奏不变），
  拖动即调整左栏宽度（240–560px 夹紧），双击恢复默认 300px；宽度记在 `ui.listW`
  （localStorage），跨会话保留。拖动过程只改本地 state，松手才落盘，不因 mousemove 重渲染表单。

- **条目定位面包屑：点击即复制，方便把「改哪个条目」一键贴给 agent**。条目列表每行悬浮出 ⧉
  （hover 才显示，不打扰），右侧详情头的「条目模板 › 条目 ⧉」整条可点；复制出的定位同时带
  人读路径（条目模板「标题」(id) › 条目「标题」(id)）与可直接执行的 CLI
  （`entry get` / `entry update --template <条目模板id> <条目id>`）——标题可能重名或被改，
  定位与命令一律用 id，agent 拿到就能精确动手，不用再猜「是哪一条」。

- **`entrylist` 字段类型：结构清单（变长行）**——一个字段的值是**行对象的数组**，行数不限；
  列（子字段）在字段定义的 `fields` 里声明。为「一个条目挂多组 链接/账号/密码」这类密集结构而生：
  tags 存不了结构，拆成多个字段又不知道会有几组。
  - 面板渲染成**密集迷你表**（列头 + 行输入框，直接增删行）；「新增字段」选「结构清单（变长行）」
    预填 名称 / 链接 / 账号 / 密码(密文) 四列，列可增删、可勾「密文」。
  - 敏感列（`sensitive: true`）与顶层敏感字段同一条边界：AES-256-GCM 密文落盘、默认读原文、
    `--mask` 打码、打码占位原样回传保留原密文（想改密码却只拷了打码值会当场报错）；
    ZIP 导出前同样把清单里的密文解开。
  - CLI 写入用 JSON：`--data '{"账号清单":[{"名称":"…","链接":"https://…"}]}'`（`--set` 认 JSON 串，
    空串 = 清空）；没登记过的键直接写行数组会自动登记成 entrylist 并从行推断列；
    `entry get` 里清单一行一条、带列标签；模板漂移把列定义也算进去（列变了 sync 会报）。

- **`sk-pdf` skill：把 PDF 转成图文 SOP 条目模板**（随包分发，`nx-sk skill install sk-pdf`）。
  解决「照着一份 PDF 手册把流程沉淀进 nx-sk」这件事每次都要重新摸索的问题 ——
  流程、脚本、坑都固化下来了。
  - 两个脚本（唯一第三方依赖 PyMuPDF，其余全是标准库）：
    `pdf_probe.py` 先探查（页数 / 每页图数 / 图片尺寸分布 / 是不是扫描件，
    图 ≤5 张就别走图文流程）；`pdf_extract.py` 出**带图片占位符的 markdown** + 导出图片。
  - **按版面坐标（y）排序拼图文**，不按页码也不按 xref 顺序 —— 这是最关键的一点：
    顺序错了文字全对而截图全错位，用户照着图文对不上完全做不下去。
  - 图片编号 `页码_页内序号`（如 `006_1`），挑图时用编号对话不易错，事后可回溯来源。
  - **技术栈（实测后写定，不是猜的）**：只用 **PyMuPDF** 一个第三方库，其余全是标准库；
    Pillow / pypdf / pdfplumber 实测都不需要，不装（少一个依赖就少一处「换机器跑不起来」）。
    选 PyMuPDF 的唯一理由是它能给 `get_image_rects()`（图片在页面上的**摆放矩形**）——
    图文拼接靠的就是 y 坐标，别的库给不出位置就不适用。
    缺依赖时脚本会打印**可操作提示**（装什么、装到哪、Windows 上装完还报错多半是解释器指错了），
    而不是只丢一句 `No module named`。
  - 条目模板结构模板：简介 / **准备材料** / 入口与地址 / 操作手册 / 常见问题 / 自检清单，
    以及账号密码各自一个 `sensitive` 字段、正文只写「见〈某字段〉」。
  - `30-pitfalls` 记的是真做一份 52 页手册时踩到的：51 张图只该留 18 张、
    占位符忘换附件 id、本地路径渲染不出、`file add` 默认移动原件、
    扫描件抽出来是空、md 图片曾被附件中心误判「未引用」。
  - 已端到端验证：探查 → 抽图 48 张 → 上传 → 建条目模板/字段/条目 → 写 md →
    `file get` 的 `usedBy` 正确指向本条目、未引用数 = 0。
  - 主 skill 补了 `md` 字段与图片引用的说明（此前完全没提，是缺口）。


### Fixed

- **短明文打码**：原规则长度 ≤ 12 的值直接显示全明文——账号 14611 整条明文。现在
  账号/密码/token/secret/身份证/电话/银行等敏感类字段一律 `maskValue`（maskValue('14611')='**'）；
  链接/镜像等 URL 类仍明文。
- **关键 key 字段识别**：从文件名启发式改为 key/label 文本匹配（`account|password|token|...`），不再
  依赖文件名含数字（`sqlh` 等字母名字段也能正确入台账）。
- **md 正文里的图片在附件中心被显示成「未引用」**：`fileReferences` 只扫 `type: 'file'` 的字段，
  完全不看 `md` 字段正文里的 `![说明](f_xxx)` —— 而图片是内嵌在 markdown 里的正式引用。
  实际影响：一份 18 张截图的 SOP 容器平台条目模板，全部 18 张图都被判成孤儿，
  「未引用」筛选会把它们捞出来，看着像附件丢了。
  - 现在 `file` 与 `md` 两种引用都反查，并给出条目模板 / 条目 / 字段的完整定位。
  - `collectFileSections` 同步放开：只有 `md` 字段的条目模板也出现在附件中心的条目模板筛选里
    （原先只有 `file` 字段的条目模板才出现，按条目模板筛选时根本找不到 md 图片所在条目模板）。
  - **顺带修掉一个更隐蔽的坑**：命中判定原先是 `findFileRecord(store, id) === rec`
    （对象引用相等）。调用方拿到的通常是 `listFiles` 加工过的**副本**，引用不同 →
    静默判成「未引用」。改成按 id / 唯一文件名判定，副本传参也能命中。

## [0.13.0] - 2026-10-18

> **BREAKING**：`nx-sk export run` / `export list`（可读导出 JSON / Markdown）已移除。
> 导出现在**只有 `nx-sk transfer` 一条路径**（`export` / `import` / `bundle-export` /
> `bundle-import` / `import-new`）。详见 [Removed](#removed)。

### Removed

- **可读导出（JSON / Markdown）整体删除**：`nx-sk export run` / `export list`、
  `POST /api/export`、`GET /api/exports`、`components/readableExport.jsx`、
  `store.exports`（历次导出历史）与 `MAX_EXPORT_HISTORY` 全部移除。
  它和备份是同一类东西 —— 「往本机目录再写一份副本」，而 ZIP 导出已经把这件事做完了，
  两套口径并存只会漂移（谁也不知道该看哪一份）。
  - 设置页移除：可读导出面板（格式 / 输出目录 / 凭据开关 / 历次导出 / 目录内文件），
    以及「默认导出格式」「默认导出目录」「导出默认带明文密钥」三项设置；
    `SETTING_KEYS` 里的 `exportDir` / `exportFormat` / `includeSecretsInExport` 一并去掉。
  - 条目模板页「更多」里的「导出 JSON / Markdown」菜单项移除（ZIP 导出 / 导入不动）。
  - **「导出导入」页与 transfer 五条命令完全不动** —— 那是本项目唯一的导出路径。

## [0.12.0] - 2026-10-18

> **BREAKING**：`nx-sk backup *` 命令与 `.nxskbak` 格式已移除。改用 `nx-sk transfer export` /
> `transfer import-new`。旧的 `.nxskbak` 文件不再可导入，请在本版发布前用 0.11.x 导出一份。
> 详见 [Removed](#removed)。

### Added

- **导出包可设口令加密**（按条目模板 ZIP 与全局 bundle 都支持）：导出选项里填口令（输两次），
  下载的包整体 AES-256-GCM 加密。密钥由口令经 scrypt 派生，与密钥库同一套参数；
  每次导出盐与 IV 都重新随机 —— 同一个包加密两次密文不同。
  - 导入是同一个入口：自动识别加密包，**先问口令**再预览 —— 不会把「缺口令」
    误报成「包坏了」。口令错 / 内容被改都在 GCM 认证阶段报错，不会解出垃圾。
  - CLI：`--passphrase`，也认环境变量 `NX_SK_TRANSFER_PASSPHRASE`（命令行口令会进进程列表）。
- **导入预览列出冲突明细**：哪条撞上哪条（同 id / 同标题）、另存会变成什么标题
  （选「另存」后实时显示 `→ 甲（导入）」）。单条目模板与整库预览口径一致。
- **零依赖 ZIP 实现**（`src/core/zip.js`：store/deflate、CRC32、路径安全校验），
  不引第三方压缩库就能产出合法的跨平台 ZIP。
- **图文（`md`）正文改用 markdown 组件渲染**（新增依赖 `react-markdown` + `remark-gfm` + `remark-breaks`，
  新组件 `web/frontend/components/mdView.jsx`）：标题、有序/无序列表、表格、代码块、引用、删除线、
  裸网址自动链接都按标准 markdown 渲染。此前手写解析只认图片与链接，SOP 里的结构在预览里全是字面量。
  - **待办可点**：`- [ ] 步骤` 在预览里就是勾选框，点一下写回正文的 `[x]`（`mdSource.toggleTaskAtLine`）。
    按解析器给的**行号**定位，不是「第几个勾选框」——嵌套列表与有序列表都不会串行；
    勾选状态只有正文一份，不另存，所以导出、CLI 读到的就是勾完的样子。
  - **图片与链接的行为保持不变**：`![说明](f_xxx)` 仍走附件库 + 放大镜（`[说明](f_xxx)` 直接打开附件）；
    只放行 http(s) 与能查到的附件 id，其余按普通文字渲染，`javascript:` 不会被执行。
  - **裸地址自动识别**（`web/frontend/mdSmart.js`，remark 插件，排在 gfm 之后）：
    `125.67.197.2:7443`、`10.0.0.1`、`localhost:7866` 渲染成虚下划线的「点击即复制」；
    `qcloud.sicau.edu.cn/login`、`example.com:8080/a?b=1` 自动补 `http://` 后点击打开。
    宁可严：TLD 黑名单（`config.json`、`README.md` 这类文件名不会被当成域名）、端口 1–65535 校验、
    前面是字母/数字/`@`/`/`/`:` 时不算起点（不在已有 URL、邮箱、路径里再识别一次）；
    代码块与行内代码原样保留。工具栏统计同步区分「链接」与「IP」。
  - **补掉解析器带进来的两个坑**：GFM 自动链接一直吃到空白，中文句子又不用空格，
    `见 https://a.com。另见` 会被整段算进 href（点开 404）—— `cleanHttpUrl` / `linkTextParts`
    按「解码后遇到中文标点即断」截断，断下来的标点回到正文；`remark-breaks` 把单个换行渲染成 `<br>`，
    保住手写那版 `pre-wrap` 的「一行一步」手感，已有 SOP 不会挤成一整段。
  - 统计与下方图库仍走 `mdInline.js`（只读解析，不参与渲染）；新增 `tests/unit/md-source.test.mjs`，
    `md-inline.test.mjs` 补了 URL 截断的用例。

### Changed

- **加密包改为「内部数据先加密，再套合法 ZIP」**：之前整个文件是密文，Windows 会报
  「压缩(zipped)文件夹错误」。现在外层始终是标准 ZIP（内含 `payload.enc` + `README.txt`），
  系统压缩工具能正常打开，只看到一个看不懂的文件；判定是否加密也只需看条目名，
  不用嗅探 magic。旧 `NXSKENC1` 整文件密文**仍可导入**，只是不再产出。
- **去掉「打码 / 明文」二选，口令即保护**（BREAKING，flag 层）：`--no-secrets` 移除。
  要分享就设口令，不设口令的包自己收好。读取侧仍兼容 0.11.0 及更早的打码包
  （遇到 `******` 跳过该字段并计数，不会把打码串当新密码存进去）。
- **「按条目模板 / 整库备份」两个 tab 合并成一个面板**：条目模板的全选就是整库导出，
  「整库」按钮只是全选的快捷方式，产物与逐栏勾选是同一个包、同一套导入逻辑。
- **导出包支持 `--no-files`**：只带元数据不带附件原件，跨机传配置时省体积。
- **`transfer import-new` 自动识别包结构**：不用手动挑单条目模板导入还是整库导入。
- **面板重排（UI）**：左右两栏（左 = 选内容 + 设口令，右 = 解密导入）；
  条目模板横向 chips，**指针移上去自动展开该条目**（点击/键盘同样可用，不只靠悬浮），
  「整库 / 清空」预设；口令与「导出 ZIP」提到卡片头部常驻，条目再多也不用滚动找按钮。
  chips 用原生 `<button>` + `aria-pressed`/`aria-expanded`，长标题省略号 + title 兜底。
- **附件中心分页**：面板每页 24 个，避免一次加载全部图片把浏览器撑爆；
  CLI 默认仍全量返回。

### Fixed

- **头部导航的分组角标显示成了条目数之和**：「求职资料」分组只有 6 个条目模板，角标却是 16 ——
  那是组内所有条目模板的条目数加总。角标紧挨组名，本该回答「这一坨里有多少个条目模板」；
  加总出来的数字看着像「这个分组本身是个条目模板、底下挂着 16 条记录」，而展开后每行
  又各有自己的条目数，既冗余又误导。现在显示**条目模板数**，并给 button 补了
  `title="求职资料：6 个条目模板"`。平铺 tab 不变（它的角标本就是该条目模板的条目数）。
- **`entryIds` 在路由层没透传**：服务层单测是绿的，但 ZIP 仍打全量。
  修复后浏览器解包确认只含所选条目。
- **group 回落不一致**：多处各自兜底成不同条目模板名，统一到一处。
- **阅读态下没有图片的 `md` 字段不再显示空的图片区**：纯文字字段（上线检查清单、常用链接）
  底下会多出「图片（0）」和一句「正文里还没有图片」，纯噪音。现在只有正文真有图、
  或正在编辑时才渲染那块；编辑态保留，因为它是「贴进来的图会出现在这里」的落点提示。
- **「另存」的标题在极端情况下会重复加「（导入）」**：`uniqueTitle` 的基准原本传的是
  `标题（导入）`，二次重名会变成 `A（导入）（导入）`，与预览里算给用户看的 `copyTitle` 也对不上。
  现在基准统一用原标题，预览与实际落盘一致。
- **空条目模板被整库选中时，chip 的 `aria-pressed` 是 false**：选中态原先按条目数推导
  （`!!n`），0 条目的条目模板于是即使用户勾了也读成「未选」—— 读屏用户得到错误状态。
  选中态现在与条目数无关。

### Removed

- **备份模块整体删除**（BREAKING）：`nx-sk backup *` 命令、`.nxskbak` 格式、
  `src/modules/backup/` 与 `references/30-export-backup.md` 全部移除。
  有文件导出就够了，本地快照备份是重复的第二套回退机制，而且两边口径必然漂移。
  - 删条目 / 条目模板 / 附件**不再留快照** —— 改为「先导出再删」，`transfer export`
    出来的包就是唯一回退手段。
  - 跨机敏感字段的重新加密逻辑迁到 `transfer`：导入后用**本机 vaultKey** 重加密落盘，
    与手填字段没有区别。
  - 导航名由「导出与备份」改为「导出导入」；旧书签 `#/backup` 自动落到「设置」。
  - 旧命令 `nx-sk backup export|import` 报「未知命令」，请改用 `transfer export` /
    `transfer import-new`（旧 `.nxskbak` 文件不再可导入）。

## [0.11.0] - 2026-10-18

### Added

- **条目模板导出 / 导入 ZIP（局部迁移）**：条目模板页右上角「更多」里有四项 ——
  导出 ZIP（含凭据）、导出 ZIP（打码）、导入 ZIP…、导出 JSON/Markdown。
  导入支持**整页拖入**，先出预览（来源/目标条目模板、条目新增与冲突、将补字段、附件新增/复用、
  凭据是否打码），再选冲突策略（跳过 / 另存 / 覆盖）确认后才写盘。
  - 包结构：`manifest.json`（条目模板定义 + 条目 + 附件清单 sha256）+ `attachments/<id><ext>` + `README.txt`；
    纯 Node 实现 ZIP 读写（store/deflate），零依赖，拒绝绝对路径与 `..`。
  - 附件按 sha256 **去重复用**；正文 / 附件字段里的旧 file id 自动重映射到新 id。
  - 导出的凭据默认明文（与 export 模块一致）；`--no-secrets` 打码，导入侧识别 `******` 并跳过该字段，
    不会把打码串当新密码存进去。
  - CLI：`nx-sk transfer export <条目模板> --out x.zip [--no-secrets]`、
    `nx-sk transfer import <条目模板> --file x.zip [--dry-run] [--on-conflict skip|copy|overwrite]`。
  - HTTP：`GET /api/templates/:ref/export.zip`、`POST /api/templates/:ref/import.zip`（原始二进制 body，
    不走 base64/JSON，避免大包膨胀 1/3 与 32MB 上限）。
  - **精确导出**：条目列表可勾选（表头全选 / 清空），选中后只打包这些条目与**它们引用到的附件**；
    `--entries` 接受 id 或标题（逗号分隔）。
  - **零配置导入**：`POST /api/import.zip`（条目模板页「导入 ZIP」/ 拖入）按包内结构**新建条目模板** ——
    字段字典、分组、KV 标记、附件一起建好；id 冲突自动加序号、标题加「（导入）」，
    同一份包可反复导入成多份，不会静默并进现有条目模板。

- **统一的全局导出 / 导入面板**：「导出与备份」页顶部是条目模板树（条目模板/条目多选、全选/清空），
  导出为一个多条目模板 bundle（`bundle.json` + 每条目模板同构 `templates/<id>.zip`）；
  下方拖入/点击选择 ZIP，先预览将产生的变更（条目模板、条目新增/冲突、补字段、附件新增/复用、凭据），
  再选冲突策略应用。全局导入逐条目模板复用单条目模板逻辑，行为与条目模板页一致。
  CLI：`transfer bundle-export --templates ...`、`transfer bundle-import --file ...`。
- **附件中心分页**：`GET /api/files` 支持 `limit` / `offset` 并返回 `page` 信息；面板每页 24 个，
  避免一次性把整库图片加载进浏览器导致 OOM；CLI 不传 limit 时仍是全量（行为不变）。

- **新字段类型 `md`（图文）**：值是一段 markdown 正文，可用 `![说明](f_xxx)` 引用附件库里的图片 ——
  为「说明 + 截屏」混排的内容（部署 SOP、报错复现步骤）准备的。
  - 编辑器（`fieldEditor.jsx`）：**Ctrl+V 直接粘截图** / 拖图片进来 / 选文件 / 从附件库插入，
    都会先上传到附件库，再把 `![名字](id)` 插到**光标处**；批量先收齐再一次性插入，
    避免连续插入跟光标位置打架。纯文字粘贴不拦截，仍走浏览器默认行为。
  - **图片统一下方成组**：正文里引用到的图片去重列成缩略图，点击开大图 —— 滚轮缩放、
    拖动平移、双击或「适应」复位、Esc 关闭（新增 `components/lightbox.jsx`）。
    截屏里的一行小字因此看得清，又不必跳到新标签页丢掉上下文。
  - 正文下方就地预览（图片内联渲染），贴完立刻能确认是不是要的那张。
  - **正文里的 http(s) 链接在预览里可直接点开**（新标签页）：裸网址与 `[文字](https://…)` 都识别。
    网址尾巴上的中文标点（`。`、`）`）会留在正文里不被吞进 href，括号按成对判断 ——
    维基式 `…/Foo_(bar)` 不会被截断。只认 http/https：`www.`、`ftp://`、文件路径一律按原文，
    否则文件名和包名会满屏变成可点链接。解析抽到 `web/frontend/mdInline.js`（纯函数，有单测），
    图片与链接共用一次扫描，`![x](https://…)` 不会再被拆成「图片缺失 + 一条网址」。
  - **外链图片 `![说明](https://…)` 直接显示**（不进附件库、需要联网），CLI 侧输出
    「[外链图片: 说明] 地址」而不是误报「图片缺失」——误报会让人以为附件被删了又重传一遍。
  - 图片走附件库（`~/nx-sk/files/`），同内容去重；正文里只留 id，所以这段文字导出成 md、
    贴进仓库 README 都能直接渲染（标准 markdown，不是自家方言）。
  - 读侧：`entry get` 把 `![说明](f_x)` 还原成「[图片: 说明] 本地路径」，并把内嵌图片一并放进
    返回的 `files` 表 —— 否则 CLI / agent 只能拿到一串 `f_xxx`。为此 `getEntry` 多回一个
    `fieldTypes`（键 → 类型），渲染据此决定要不要做这层还原。
  - 面板的类型下拉框改为「中文名（id）」，如「图文（可贴图）（md）」——此前只显示内部 id。
  - **`deploy` 模板同时新增 `sop` 字段**（`md` 类型，`fill: optional`）：部署资源的「操作步骤（图文）」。
    已建的 `deploy` 条目模板不会自动回溯，用 `nx-sk template sync deploy` 补上（只增不改）；
    `references/50-deploy.md` 同步补了「写操作步骤」一节（含「截屏里有 token 先打码」）。

- **新预置模板 `deploy`（部署配置）**：把 Dockerfile / docker-compose / k8s 清单存成**可复用资源**。
  一份文件一个条目 —— `content`（文件原文）+ `path`（建议落盘路径）+ `vars`（复用前要替换的变量）
  + `usage`（何时用、坑在哪）+ `kind` / `stack` / `tags` / `files`。
  只有正文、没有后三项的配置是「没有上下文的 YAML」，下次没法照着用，所以它们不是可选装饰。
  首次运行随其余 5 个模板一起播种（内置模板共 6 个）；**已有 store 不会自动回溯**，用
  `nx-sk template add deploy --preset deploy` 补上。
  - 约定：`content` 里**只写 `${VAR}` 占位**，真值放「密钥」条目模板（密文落盘）。
    配置文件是最容易被整份复制粘贴分享的东西（发同事 / 贴 issue / 进聊天记录），
    两者混在一起等于给凭据开了一条最宽的出口。这条写进字段 hint 和 `references/50-deploy.md`。
  - 新增 ref 文档 `50-deploy`：为什么单开一个条目模板（vs 附件库 / git）、`kind` 取值约定、
    复用四步（找 → 取正文 → 替换变量 → 落盘）、什么时候不该放这里。SKILL.md 的 ref 路由表已登记。

### Fixed

- **正文预览整篇「图片缺失」，下方图库却正常**：图片 token 只带 `src`，而渲染层按 `id`
  去附件表里查记录 —— 查表键成了 `undefined`，于是每张图都判定为「不存在」。
  图库走的是 `imageRefs`（输出 `id`），所以缩略图反而全都正常，形成「下面 18 张都在、
  正文说一张都没有」的怪象。现在 token 同时带 `id` / `src`，`recordOf` 两个都认，
  并用真实浏览器验证：`imgs=18 / missing=0 / thumbs=18`，另加 token 形状的回归测试。
- **CLI / 另一个标签页导入的附件，面板里整篇显示「图片缺失」**：附件列表缓存没有失效时机，
  页面一直按进入时那份渲染。整份 SOP 的 18 张图是 CLI 导入的，因此正文全部报缺失
  （附件中心却能看到）。现在缓存加了 1.5s TTL，且图文字段 / 附件字段在挂载时**强制刷新一次**；
  图片还没拉回来时显示「正在加载图片…」，不再把「未加载」误报成「不存在」。
- **「不填」提示把已填值的可选字段也算进去**：`excluded` 是**策略标记**（`fill: optional/avoid`），
  不代表字段空着。于是「容器平台」这种把可选字段也填满的条目，会被报成「另有 7 项已标不填」，
  与事实相反。现在 CLI（`entry list` / `entry get`）与面板都只列**真的空着**的可选字段。
- **图文字段刚粘贴的图不显示预览，一直显示「图片缺失」**：附件列表带缓存，上传成功后
  `listAttachments()` 返回的仍是进入页面时那份，新 id 不在表里；而预览是按 id 查表渲染的，
  于是图明明已经进了附件中心，字段里却查不到。现在上传后先把返回的记录**就地并进列表**
  （`mergeFiles`，按 id 去重）再强制刷新服务端台账 —— 预览不再依赖列表是否刷新过。
  另外「图片缺失」的悬停提示写清了原因：指向的附件可能已在附件中心被删除，重新粘贴会得到新 id。

- **`entry get` 按行渲染多行正文**：此前 `[String(v)]` 把整段塞进第一行，只有首行带键名列宽，
  后面每一行都从第 0 列开始 —— 一段 40 行的清单打印出来像「掉出了表格」，人眼没法对。
  现在续行统一缩进到内容列（对长 YAML / Dockerfile 尤其明显）。
- **`settings.defaultSection` 不再是死配置**。此前它只是被落盘，**没有任何读取方**：
  面板初始 tab 来自 `DEFAULT_UI.view = 'job'`（写死），CLI 也不读它 ——
  于是「默认条目模板」改完毫无反应，删掉 `job` 条目模板还会让首屏停在一个不存在的 id 上。
  - 面板当前 tab 的解析规则抽成纯函数 `src/web/frontend/activeView.js`：
    **地址栏深链 → 本次选择 → `settings.defaultSection` → 第一个 tab**，
    并由 `tests/unit/active-view.test.mjs` 覆盖两条最容易回归的分支
    （boot 之前不许兜底，否则深链被第一个工具页顶掉；默认条目模板指向已删条目模板要优雅降级）。
  - 当前 tab 不再写 localStorage：它归地址栏管。两个记忆源并存时，
    落盘的那个会永远压住默认条目模板，这正是「改了设置看不到效果」的来源。
  - 写入 `defaultSection` 时校验条目模板真实存在（写标题也认，归一成 id），
    失败会列出可选项而不是静默存一个永远不生效的值；设置页改成下拉选择，不再手打 id。
    `setting get` 仍然列出这一项（带校验器的标量项，不是「结构化项」）。
- **`template sync` 会报告「模板漂移」**：同名字段在「条目模板 vs 模板」之间哪些属性不同
  （label / type / group / hint / options / maxItems / sensitive / fill），`--dry-run` 也报。
  仍然**只增不改** —— 定义归条目模板，你可能就是刻意改过的；提示里给出真正能跟进的命令
  （`--fields` 整份替换，或先 `--remove-field` 再 `--add-field`）。
  `upToDate` 仍只看「有没有可补的」，否则改过一个标签就会永远报「不是最新」。

### Changed

- **字段类型清单单一来源**：`bootstrap` 下发 `fieldTypes`，面板「新增字段」的类型下拉框据此渲染。
  此前 `modules/templates/view.jsx` 自己抄了一份 10 项清单 —— 后端加一种类型时下拉框永远看不到它。
- **文案修正**：内置模板是 **6 个**（`job` / `secret` / `projects` / `internships` / `campus` / `deploy`），
  而 `template presets` / `template add` 的摘要与 `--preset` 的提示一直只写「求职 / 密钥」，
  会把人引向「只有两个模板」的误解。README 与 `assets/nx-sk/SKILL.md` 的条目模板表同步补齐，
  并说明「这 6 个是首次运行播种的默认值，不是固定清单」。

## [0.10.0] - 2026-10-15

### Added

- **「条目模板管理」重做成容器 + 拖拽**（设置页）。整页只有一个心智模型：一个条目模板要么在「平铺」里、要么在某个分组里、要么在「隐藏」里；拖，就是把它从一个容器挪到另一个。
  - **「隐藏」不再是一个开关，就是一个容器**：与分组同构，拖进去即不进头部（`#/条目模板` 直达仍可用）——「显隐」与「归组」因此是同一套操作，不用记两种交互。
  - **拖拽实时预览**：拖动过程中列表就按落点重排（被拖的行半透明停在新位置），松手直接提交这个顺序——所见即所得，不再「先松手再猜落在哪」。
  - **平铺区也能拖排序**：新增 `settings.navOrder`（条目模板 id 数组）——显式排过的按它排，没排过的新条目模板按条目模板自身 `order` 跟在后面，所以「从没拖过」= 老行为不变。
  - 行内只留一个「移出」逃逸按钮（上一版的 上移/下移/显示中/隐藏中 全部去掉）；分组把手可拖，换分组之间顺序。
  - 设置页改为**一次保存**：标量设置与导航配置一起存，顶部只出现一次「有未保存的改动 / 保存 / 放弃改动」。

- **`settings.navHidden` / `settings.navOrder` 的后端校验**：与分组同构的「条目模板 id 清单」校验（条目模板必须真实存在、去重保序）；CLI 三种写法都认：`--set navOrder=["a","b"]` / `navOrder=a,b` / `navHidden=a`。`setting get` 人类模式现在能一次看全「条目模板 + 隐藏状态 + 平铺顺序 + 分组」。

### Fixed

- **拖拽预览抖动**：两个自己推自己造成的——① 行内 `dragover` 冒泡到容器后会被当成「拖到空白处」翻成「追加到末尾」，指针压在被拖的行上时两种判断来回切；② 落点取自「预览后」的行号，预览一重排索引就变。现在行内就地拦下（`preventDefault` + `stopPropagation`，悬停在自己身上时保持落点不重算）、插入位取自原始配置（+ 指针在上半/下半决定前后）、值没变就不 setState。实测：停在落点边界采样 8 次顺序不变，慢速扫过整列只单调变化 4 次。
- **分组下拉鼠标下滑就消失**：pill 与菜单之间那 4px 空隙被判成「离开」——补透明桥 + 离开延迟 140ms。

## [0.9.2] - 2026-10-15

### Added

- **分组内的条目模板顺序可调**：设置页的每个分组改成**有序列表**——每个成员一行（序号 + 名称 + 条目数），用「上移 / 下移」调整，**头部展开列表就按这个顺序显示**；「移除」出组，下方列出尚未归组的条目模板（点一下追加到组尾）。组内出现「条目模板已删除」的行会标红提示（保存前移除即可，否则保存会被后端的严格校验拦住）。

## [0.9.1] - 2026-10-15

### Fixed

- **设置页保存无效：面板发的 body 键被静默丢掉**。HTTP body 经 `applySpec` 只保留**声明过的** args/flags（有意严格，防止多余字段流进 service），而设置页发的是平铺的 `{exportDir: …}` / `{navGroups: …}` → 全被丢掉 → service 收到空 patch，只报一句“至少要给一项：setting set --key …”（根因离现场很远）。改为走声明过的 `set`（HTTP 形态 `{set: {k: v}}`，`spec.js` 本来就写着）。**面板「默认行为」卡的保存此前同样是坏的**，一并修好。
- **分组下拉鼠标下滑就消失**：pill 与菜单之间那 4px 空隙被鼠标穿过时判成“离开”，菜单刚展开就消失——补一块透明桥盖住空隙，并在离开后延迟 140ms 再关（斜着从 pill 划到菜单行也不闪）。
- 面板文案里两处 markdown 的 `**` 直接显示了出来（JSX 不渲染 markdown）——改为 `<b>` / 纯文本。

### Added

- **一致性断言：视图写请求的 body 键必须在 action 里声明过**（含反证：喂一段未声明键的合成代码，断言规则确实判红）。扫全部模块 view，把“发了未声明的键 → 静默丢掉 → 下游报一个离根因很远的错”这类问题钉死在测试里。

## [0.9.0] - 2026-10-15

### Added

- **头部导航分组：设置里自己配，条目模板收拢 + 悬浮展开**。条目模板越建越多时，头部一排 pill 一眼分不出主次——现在可以在**设置页**（或 CLI）把同域条目模板归成一组（如 项目经历 / 实习工作经历 / 校内职务实践 / 学校信息 / 申请相关 →「求职」），头部只显示**一个分组入口**（带成员条目数汇总），**悬浮展开上下列表**选具体条目模板（点击行切换、当前条目模板加粗；外点 / Esc 关闭；触屏点 pill 也能开）。
  - 配置存在 `settings.navGroups`（`{title, templates[]}` 数组，**数组顺序 = 头部显示顺序**）；缺省空数组 = 全部条目模板平铺（老 store 读一次自动补默认，无需迁移）。
  - 校验严格且明确：形状不对 / 条目模板不存在 / 一个条目模板进两个组 / 缺组名 / 空组 —— 都报 `INVALID_INPUT` 并说清是哪一组哪一项（条目模板写**标题**也认，统一归一到 id）。
  - 分组只是**显示配置**：不动条目模板与条目数据；组内条目模板被删掉时头部优雅略过（配置保留）。CLI：`nx-sk setting set --set 'navGroups=[…]'`，清空即恢复平铺。
  - 未分组的条目模板与系统工具（附件 / 导出与备份 / 设置）照旧平铺，顺序不变。

## [0.8.2] - 2026-10-15

### Fixed

- **`file update --name` 改名不带扩展名时，物理文件丢扩展名**：磁盘上只剩 `身份证人像面-示例`（无 `.jpg`），而台账 `ext` 字段还记着 `.jpg`——内联预览、系统默认程序打开、`backup --with-files` 还原出来的文件全部哑掉。现在 `relocateFile` 会在新名字没有扩展名时**自动接回原扩展名**；名字自带扩展名则原样保留（不重复追加）。
- **历史连写的附件值解析不出来**：0.8.0 之前 `--set 头像图片=f_a,f_b` 会把两个 id **连成一个字符串**存进 values，`fileIdsOf` 此前不拆串内分隔符 → 面板显示「未解析」。现在 `fileIdsOf` / 前端 `toIds` 对字符串统一按 `,，、;；` 拆开——单值、数组、连写串三种历史形态都能归一（附件名里带逗号的极端情况请改用 id 关联）。

## [0.8.1] - 2026-10-15

### Added

- **条目里的附件字段框支持拖拽上传**：把文件（可多个）直接拖进 `file` 字段框即上传并追加到列表，悬停时虚线描边提示（与「附件」中心同一套视觉语言）；超过 `maxItems` 上限时拖入会明确提示。之前只有「附件」中心页支持拖拽。

## [0.8.0] - 2026-10-13

### Added

- **`file` 字段支持多附件：值 = 附件 id 的列表**。一个字段可以挂**多个**附件（简历多版本、头像多张、证书多份）——CLI 逗号分隔（`--set 简历附件=f_aaa,f_bbb`）或 `--data` 传 JSON 数组；面板字段控件改成**列表**：一次**多选**上传、从附件库逐个追加、逐行移除（下载 / 复制路径照旧）。
  - **新写入统一存数组**（哪怕只有一个）——`entry get --json` 与导出里 `file` 字段的值形状一致；**历史单值字符串原样兼容**（读、反查、搜索、面板编辑都按「单元素列表」处理），不做数据迁移，下次在面板编辑保存后统一成数组。
  - 反查 / 搜索 / 渲染全部按列表走：列表里的**任一**附件都能被 `file get` 反查到「被引用」；按**任一**附件名都能搜到条目；`entry get` 里多个附件各占一行（附件名 + 物理路径）。
  - 数量上限复用 `maxItems`（与 `tags` 同一套属性与报错口径，默认不限）；未登记的键写入 `f_` 形态的值会自动登记成**附件字段**（而不是文本 / tags）。

## [0.7.1] - 2026-10-13

### Changed

- **`textarea` 字段自适应高度，所见即所得**。`type: 'textarea'` 字段（自我介绍、个人优势、备注等）从固定 `rows={3}` 改为按内容撑开——填多少显示多少，不再需要滚轮。初始留 2 行下限避免空字段塌成 0；关掉浏览器默认拖拽手柄与滚动条以免和自适应打架；用 `useLayoutEffect` 避免「旧高度 + 新内容」闪一帧，删字时也能正确回缩。

## [0.7.0] - 2026-10-13

### Added

- **导入缺省「合并」：只增不减，不再整份替换**。`backup import` 旧行为是整份替换——跨源导入一个老结构的备份，本机条目模板结构、条目、附件台账全被覆盖成备份的样子（原始事故：求职条目模板的「附件资料」组消失）。现在缺省按「只增不减」合并：补缺失的条目模板/条目/附件台账、补空字段、把备份多出的分组与字段只增补进已有条目模板（复用 `mergeTemplate`）；**两边都有值且不同 → 保留本地**、列入冲突清单交用户处理；本地已有数据与结构**永不删改**。KV 条目模板按名称匹配（跨机器 id 不可靠），普通条目模板按 id。导入完成输出完整报告（CLI 文本 / 面板弹窗）：新增、补空、冲突、结构差异、附件统计、快照路径；`--dry-run` 可先看计划不落盘。`--replace` 保留旧的整份替换语义。敏感字段的补空值自动用本机 vaultKey 重新加密；报告里的值一律打码，密钥明文不进报告。
- **`backup export --with-files`：附件原件入包（压缩包式）**。附件台账随包携带升级为**恒定行为**（v3 格式——0.5.x–0.6.2 的包根本不含 `files`，任何一次导入都会把台账清零，本次一并根修并加了回归钉）；`--with-files` 再把台账指向的原件读成 `{rel → {b64, sha256}}` 单块加密嵌入 `filesData`（与主数据同一把口令派生 key）。导入时自动落盘还原（sha256 校验；磁盘已有且内容不同以磁盘为准）；v2 旧包继续可导，缺原件在报告里如实列出。

### Changed

- 面板「加密备份」：导出加「连附件原件一起打包」勾选；导入拆成「解密并导入（合并）」与「整份替换…」（danger 确认）两个动作；结果以报告弹窗呈现；超过 28MB 的包提示走 CLI（接口请求体上限 32MB）。

## [0.6.2] - 2026-10-12

### Fixed

- **加密备份：跨机器恢复后 store.json 里 secret 字段仍是密文**。0.6.1 把 secret 字段解开成明文后直接落回 store.json——丢了本机「落盘密文」防护。回归到 0.5.1 的设计：导出时用本机 vaultKey **解开** secret 字段、整包口令加密入 `.nxskbak`；导入时解开整包后**用本机 vaultKey 重新加密** secret 字段再写回 store.json。两条安全边界各自独立：本地靠 vaultKey、传递靠口令。

## [0.6.1] - 2026-10-12

### Changed

- **加密备份跨机器恢复：密钥条目模板与其他条目模板走同一路径**。`backup export --password` 导出时，先把 secret 条目模板的密文字段用本机 vaultKey **解开为明文**，再随整份 payload 一起用口令派生密钥（AES-256-GCM）加密入 `.nxskbak`；导入时直接拿明文落回 store.json，B 机不需要 A 机的 `~/.vaultkey` 即可 `key get` 出原文。理由：密钥条目就是一段文本，"跨机器恢复要看"才是它的实际场景，再绕一层「reWrapped 兑回本机 vaultKey」是多余的间接层。落回 store.json 后，下次写入会由 B 机 vaultKey 重新加密（落盘仍是密文），所以单机"store.json 泄露不等于密钥泄露"这条不变量没退化。

## [0.6.0] - 2026-10-12

### Added

- **agent 手册补齐附件域**：随包分发的 `assets/nx-sk/` 新增 `references/40-files.md`（附件库：导入默认移动、`file` 字段值 = 附件 id 的链接、可逆还原、附件中心为什么由条目模板驱动、看不到上传字段怎么办），并在 `SKILL.md` 与 `README.md` 的 ref 路由表登记；同步修订 `10-templates-entries`（求职模板 79 字段 / 10 分组、字段类型表补 `file`、条目模板命令补 `sync`）与 `00-design`（core 清单补 `attachments`、错误案例补附件组织方式的取舍）。

### Changed

- **顶栏层级重排**：品牌升为标题（15px / 700），副标题与版本号降为从属元信息并整体右移，超长存储路径自动省略（完整值在 `title`）；身份栏与导航栏拉开 padding 差异，并在「内容条目模板」与「系统工具」之间加一条分组细线；计数降为等宽小字。

### Fixed

- **默认视图被顶成「条目模板」**：`/api/bootstrap` 返回前用静态视图兜底并写回 ui 状态，导致默认视图与头部高亮错位（首屏还会覆盖 `#/job` 这类深链）；改用 `booted` 门控——未拿到 bootstrap 就显示「正在装载…」，不兜底、不写入。顺带清理已无定义的 `header.top .meta` 样式，残留处改用已有的 `.muted`。
- **CI 跨平台单测**：附件单测里 `join('\\')` 拼路径只在 Windows 成立，ubuntu 上 ENOENT——0.5.0 / 0.5.1 因此都没发出去；改为跨平台 `join(...rel.split('/'))`。

## [0.5.1] - 2026-10-12

### Fixed

- **加密备份跨机器恢复后密钥条目模板无法解开**（原始事故：用户将 A 机 `backup export --password` 出的 `.nxskbak` 文件拷贝到 B 机再 `backup import` 后，B 机 `key get` 报「密钥或密文与写入时不一致」）。原因：原备份包只对整包加密，**包内密文字段仍用 A 机的 `~/.vaultkey` / `NX_SK_PASSPHRASE` 派生 kid**——B 机的本地密钥与其不一致，GCM 校验失败。修法：导出时给每条密文追加一个口令派生的 `reWrapped` 副本；导入时解开 `reWrapped` 拿明文、用 B 机本机 vaultKey 重新加密后写回主字段、`reWrapped` 丢弃——B 机后续 `key get` 走的就是 B 机的本机密钥。备份包不再依赖导出机的本地密钥状态；同时给 smoke 加了「换 vaultkey 后口令导入仍能解出明文」的端到端断言。

## [0.5.0] - 2026-10-12

### Added

- **统一附件管理（本地文件存储 + 可逆移动）**：新增「附件」模块（CLI `file list|get|add|update|remove|content|restore|open`，Web「附件」工作台，HTTP `/api/files` 一组路由）。
  - 所有附件原件统一落在 `~/nx-sk/files/`，元数据随 `store.json` 落台账；按 sha256 自动去重——同一份原件只存一次，可被多条条目共享。
  - 本机路径导入**默认移动**（提交附件 = 把原件搬进 nx-sk 目录），`--copy` 才保留原件；Web 拖拽 / 选择上传为复制语义（浏览器无法删除任意路径文件）。
  - **可逆**：`file restore` 把附件移回原始位置（或 `--to` 指定目录）并撤销台账；`--copy` 只导出副本、库中保留。
  - 每个附件给出物理路径与浏览器链接（`/api/files/:id/content`，支持内联预览与 `?download=1` 下载，正确的 Content-Type 与 UTF-8 文件名）。
  - 新增 `file` 字段类型，**值 = 附件 id**：id 全局唯一 → 各条目的附件空间天然隔离；去重后同一原件又可被多条条目引用。求职模板新增「附件资料」组：**简历附件 / 头像图片 / 成绩单 / 证书扫描件（不必填）**。
  - **上传 / 选择发生在条目里**：条目表单的 file 字段可直接「上传文件」或从附件库选一个，保存即建立链接；字段里显示附件名 / 缩略图 / 物理路径 / 下载 / 清除。
  - **「附件」中心由条目模板驱动、不预定义**：不做指派，也没有预设分类或槽位；筛选片按「哪些条目模板在引用附件」动态生成（外加「未引用」），每张卡片显示被哪个条目模板 / 条目 / 字段引用（`fileReferences` 反查）。CLI 侧为 `file list --template <条目模板|none>`。
  - 修复 `file update` 的结果被误报成「已还原」的渲染 bug（还原与更新的 payload 都带 `path`，现改用独立的 `restored` 标记区分）。
  - HTTP 请求体上限由 4MB 提升至 32MB（base64 上传扫描件 / 照片）。

- **`template sync`：按模板补齐条目模板字段（只增不改不删）**：条目模板字段字典是**持久化数据**（实例化时深拷贝，此后独立演化），模板新增的字段**不会回溯**到已建条目模板——于是「模板给求职加了 `file` 的附件字段，老条目模板里却看不到上传入口」。新增 `template sync <ref>`（CLI）/ `POST /api/templates/:ref/sync`（HTTP）/ 条目模板编辑弹窗的「同步模板字段」按钮，把模板里新增、本条目模板还缺的分组与字段补进来，并保持模板顺序；已有字段（含用户改过的 label / hint / fill）与自定义分组原样保留。带快照与 `--dry-run`。顺带修复 `template update --add-field` 引用未声明分组时不补声明、导致面板整组字段消失的隐患。

## [0.4.0] - 2026-10-08

### Added

- **口令对称加密的整库备份 / 恢复（导入导出）**：新增「加密备份」模块（CLI `backup export|import`，Web 同名面板，HTTP `POST /api/backup` 与 `POST /api/backup/restore`）。
  - 导出：设置口令 → 整份数据（条目模板 / 条目 / 设置）经 **scrypt 口令派生密钥 + AES-256-GCM** 加密为单个 `.nxskbak` 文件并在浏览器下载；文件内含随机盐，**口令不落盘**。
  - 导入：选择备份文件并输入口令 → 解密校验后整份恢复；**恢复前自动给当前数据留安全快照**（可回滚）。
  - 口令错误或文件被篡改：GCM 认证失败、明确报 BLOCKED，且不改动当前数据；两个动作均支持 `--dry-run`（只演练 / 只解密校验）。
  - 口令也可用环境变量 `NX_SK_BACKUP_PASSWORD` 提供；复用 `core/crypto.js` 原语，与字段级密钥库（`core/vault.js`）相互独立。

## [0.3.4] - 2026-09-26

### Added

- **多行值的可靠通道**：`key set <名> -`（stdin）与 `key set <名> --data @文件.json`
  （也接受 `-` 与 JSON 字面量）。对象含 `value` 键时取它，只含一个键时取那个键，
  多键且无 `value` 直接报错而不是猜。

### Fixed

- **Git Bash 下多行参数不再被静默截断**（原始事故）：转发器里 `exec node` 走的是
  PATH 上的 node，而它可能是 Volta 之类的中转 shim，那一跳会把 `$'l1\nl2\nl3'`
  截成 `l1` 且**不报错**——一次性凭据就这么丢掉大半。改为直连本进程的
  `process.execPath`，并带路径失效回退（node 升级换目录时退回 PATH，重跑
  `link:local` 即恢复）。
- **恢复被删的 `references/40-extend.md`**：它与 SKILL.md 路由表里的条目被**同时**
  删掉，于是「路由表 ↔ 目录双向对账」两边一起变空、照样通过——这个 ref 就这样被
  删了两次。新增断言钉住「ref 体系整体不被削掉」（必存 ref 下限 + 编号升序唯一），
  已做反向验证（删文件时确实变红）。

### Notes

- **`.cmd` 那条路修不了**：实测直连真实 `node.exe` 与走 shim 结果**完全相同**
  （多行都截断、尖括号都失败），瓶颈是 cmd.exe 解析 `.cmd` 内容时的 `%*` 展开。
  cmd / PowerShell 下多行值必须走 `-` 或 `@文件`。
- 原计划要在 CLI 里做「检测到含换行就拒绝」，实测后**放弃**：损坏后 CR 是被删掉而非
  保留（`$'a\rb'` 实际落盘 `"ab"`），零真阳性；而 `@文件` 读入的合法 CRLF 多行值含
  CR，会被自己的检测拦住（高假阳性）。LF 截断后与合法单行值不可区分——可靠信号不存在。

## [0.3.3] - 2026-09-26

### Fixed

- **自定义条目模板在 Web 面板整页空白**：条目模板的分组元数据有两条读取路径——CLI 从字段
  **推导**（`groupFields(fields)`），面板按**声明数组**（`template.groups`）渲染。
  用 `template add --fields '{…"group":"basic"…}'` 建条目模板而没同时给 `--groups` 时，
  `groups` 是空数组：CLI 显示正常、面板的字段表单整组消失，而页面本身不报错，
  看起来就像「这个条目模板不存在」。
- 修复：新增 `syncSectionGroups()` 把「分组声明 ⊇ 字段引用」钉成**条目模板不变量**，
  规则只写一份，在 `normalizeSection`（store 读写的唯一收口）与 `template add` 的
  草稿两处调用——**存量数据读一次即自愈**，此后 `--add-field` / 面板加字段引用到
  未声明的分组也会自动补齐声明。

### Changed

- CHANGELOG 中 0.3.1 那条安全说明不再复述被清除的原文（说明「清理了 PII」的句子
  本身不该再带上那份 PII）。

## [0.3.2] - 2026-09-25

### Fixed

- **密钥页 CRUD 全挂**：`guard` 返回的包装函数不透传参数，所有 `guard(async (row) => …)`
  形式的行级操作拿到 `undefined`，读 `row.name` 抛
  "Cannot read properties of undefined (reading 'name')"。改值/改名/删除、
  条目模板页 8 个操作、导出 dry-run 全部中招；blur 触发的改名让「点一下别处就报错」。
- `kvTable.rename`：改名成功后 `draft` 的键同步迁移到新名（原先留在旧键下，
  值输入框显示为空、blur 会把值写回旧键名）。

## [0.3.1] - 2026-09-25

### Security

- **清除文档与帮助文本中的真实个人信息**：真实姓名与邮箱拼音样例统一替换为占位符
  （姓名→`张三`、邮箱前缀→`zhangsan`），涉及 skill 文档示例（`assets/nx-sk/references/`）、
  CLI 帮助文本（`help entry`）、面板 toast 提示与单测夹具；提交作者身份统一为
  `nx-sk <nx-sk@local>`。已用 `git filter-repo` 重写全部历史并 force-push。
- 0.3.0 因包含上述信息已在 npm 标记 deprecated（unpublish 被 granular token
  2FA 政策拦截，需官网手动删除）。

## [0.3.0] - 2026-09-25

### Added

- **字段填写策略 `fill`：`normal` / `optional` / `avoid`** —— 有些格子填了反而减分
  （应届生的「上一家公司」、政治面貌为「群众」时的「入党时间」），这次把这种判断做成**数据**。
  - `optional`（不必填）与 `avoid`（不填）**既不计入完整度的分子、也不计入分母**。
    完整度这个数字是用来导航「还该补什么」的，被一批主动跳过的字段长期压着就失效了。
  - 它们不会被藏起来：`serializeEntry` 新增顶层 `excluded[]`，与 `missing[]` **并列**
    （「主动跳过」和「还没填」是两件事）；`completeness` 新增 `excluded`（个数）与
    `excludedFilled`（标了不填却仍然填了的个数，非 0 就说明策略该更新了）。
    CLI 的 `entry get` / `entry list` 把两者分开报，面板在字段标签上打中性标签。
  - 新增 `template update --fill <字段>=normal|optional|avoid`（可重复，label 或 key 都认；
    改回照常填传 `normal`）。`entry fields` / `template dump` 的字段字典输出带上
    `fill` 与 `fillLabel`。
  - `validateFieldDef` 放行 `fill` —— 该函数是**白名单**，漏了会静默丢弃新属性，
    后果是「用户设了不填、完整度照旧算它」，很难查。非法策略报错而非忽略；`normal` 是缺省、不落盘。
  - **非破坏性**：没有任何字段带 `fill` 时，行为与之前完全一致，旧 store 无需迁移。

### Fixed

- **「面板无 emoji / 不使用原生弹窗」这条守卫覆盖不全**：它只 `readdir` 了
  `src/web/frontend/` 的**直接子文件**，于是 `frontend/components/`（`fieldEditor.jsx`、`ui.jsx`）、
  `App.jsx`、`main.jsx`、`api/` 全都没被扫到 —— 等于**面板规则不覆盖面板**；
  `src/core/`、`bin/`、`scripts/` 同样漏了。改为递归收集并补齐这几处，
  顺手清掉 `core/render.js`、`core/store.js` 里两处漏网的 emoji。
  已按项目「改完规则必须反向测试」的要求验证：往原先扫不到的 `components/fieldEditor.jsx`
  注入 emoji，测试如期变红，还原后恢复全绿。

## [0.2.0] - 2026-09-24

### Changed

- **【破坏性】密文字段默认原文显示**，打码改成显式选项：
  `--reveal` 全部换成 `--mask`（`key get/list`、`entry get`、`template dump`、`GET /api/keys?mask=1`）；
  导出默认也含明文（`settings.includeSecretsInExport` 默认 `true`，要打码加 `--no-secrets`）。
  理由：本机单人工具，数据是给自己看的，默认打码等于每次先拦自己一道。
  **落盘仍然是 AES-256-GCM 密文**——「store.json 泄露」不等于「凭据泄露」这一点没变。
  面板里的勾选框从「显示密文字段明文」翻成「打码显示（投屏/截图时用）」，默认不勾。
- **【破坏性】skill 不再出现在 Web 面板**：删掉 Skill tab 与它的视图；`skill install` / `skill get`
  仍完整保留在 CLI（用户明确要求，偏离了骨架 ref「三条最高优先级命令要有 Web 入口」的建议）。
- **【破坏性】密钥条目模板从 8 字段缩成极简 KV**：只保留「名称（条目名）→ 值」。
  删掉了服务商 / 接口地址 / 模型 / 用途 / 有效期 / 额度 / 备注 ——
  存一个 key 不该先填一张表；「这个 key 干什么用」写进键名里就够了。
  - **自动迁移**：`store.json` 版本升到 `2`。首次读盘时把旧 `keyValue` 的值搬到 `value`，
    并**先留一份迁移前的原始文件快照**到 `~/nx-sk/backup/…-migrate-v1-to-v2.json`；
    其余旧值**不删除**（不再显示 ≠ 删掉），`bootstrap --json` 的 `migration` 字段会报告迁移结果。
  - 迁移幂等：`version` 落盘后不再触发。

### Added

- **README 补「安装」节**：`npm link` 做成全局垫片（全局 node_modules 是指向项目的软链，
  改代码即刻生效）、skill 的**软链垫片**做法、以及 `npm unlink -g nx-sk` 的回退方式。
- **skill 在本机改成软链**：`~/.claude/skills/nx-sk` 与 `~/.workbuddy/skills/nx-sk`
  现在都软链到项目 `assets/nx-sk`（与 `server-cli-web-scaffold` 同一种做法）。
  `skill install` 装的是**副本**，只在分发/跨机器时用；日常用软链才不会让 agent 拿到旧版手册。
- **【破坏性】KV 条目模板在面板里就是一张表**：`secret` 标了 `kv: true`，面板渲染成
  「名称 / 值」两列表格（改值即改、加行即加键、行内重命名、一键复制），
  **不再有**条目列表、字段表单、完整度百分比 —— 那些只对「一族同构条目」的条目模板（求职）有意义。
  CLI 侧 `key *` 缺省作用在标了 `kv` 的条目模板上，并新增 `--template`；
  `settings.kvSection` 这个间接层**删掉**（哪个条目模板是 KV，由条目模板自己说了算）。
- **KV 条目模板拒绝加字段**：往里塞字段会让「值在哪一列」变得不确定，所以直接报错并指出
  该用 `key set`。这条是真实事故换来的：早先面板那行「KV 直填」把 `3123312=xxx`
  登记成了字段，用户看到的是一堆无意义的「模板建议」。
  配套 v2 → v3 迁移：把误当字段用的值搬进值列，字段收成一个，旧键一律不删，迁移前留原始快照。
- **`entry update` 改名时挡住重名**（同条目模板已有同名条目报 `CONFLICT`）——
  重名会让「按名字取」变成二义。
- **字段台账不再拦写入**：`--set 任意键=值` 一律能存，没见过的键自动登记
  （键名就是字段名，**中文也可以**；类型按值推断：`是/否` → bool、数组 → tags、其余 → text）。
  `--allow-new-field` 随之取消（它现在是默认行为）。
  **刻意不推 number**：18 位身份证号这类长数字超过 2^53，推成数字会静默丢精度。
- **面板加「KV 直填」行**：敲 `字段=值` 回车即写入，不再必须先在分组表单里找到那一格；
  「未填 N 项」也从告警口吻改成中性的「模板建议里还有 N 项没填（不影响使用）」。
- `assertFieldKey` 放宽到允许中文（仍挡空白 / 路径分隔符 / `..`），
  这样 `--set 微信号=xxx` 存下去就是 `微信号`，不必再记一个英文别名。
- **`key` 系列命令（KV 直通）**：`key set <名称> <值>` / `key get <名称> [--reveal]` /
  `key list [--reveal]` / `key remove <名称>`，对应接口
  `PUT /api/keys/:name` / `GET /api/keys/:name` / `GET /api/keys` / `DELETE /api/keys/:name`。
  - `key *` 是 `entry *` 的**语法糖**，与 `entry` 同模块、共用同一批 service 函数
    （加解密 / 打码 / 快照 / `--dry-run` 只有一份实现），有一致性测试钉住「不许另起一套」。
  - `key set` 是 **SET 语义**（同名覆盖，返回值带 `created`）。这是它与 `entry add`
    （同名报 `CONFLICT`）唯一刻意的差别。
  - 重复写同一个值 → `{ status: 'skipped', unchanged: true }`，不重写密文、不留快照。
  - 作用条目模板由新设置项 `settings.kvSection` 决定（默认 `secret`）。
- CLI 位置参数与 flag 的优先级明确为**显式 flag 覆盖位置参数**，
  于是 `key set K <值>` 与 `key set K --value=<值>` 等价 ——
  后者是值以 `-` 开头时唯一可用的写法。

### Fixed

- `cli.js` 的 `parseArgs` 原本让位置参数覆盖同名的显式 flag，导致 `--value=` 被静默忽略。
- `key set` 的「值没变」判定原本只比明文，面板原样回传打码值时会被误判成覆盖
  （多写一次密文 + 多留一份快照）。现在明文相同与掩码相同都算「未改动」。

## [0.1.0] - 2026-09-24

首个版本：本机个人资源管理器（server-cli-web 骨架的完整实现）。

### Added

- **条目化数据模型**：条目模板 = 一组同构条目 + 一份字段字典（字典是数据，不是代码分支）。
  内置两个模板：`job`（求职 / 个人信息，9 分组 75 字段）、`secret`（密钥，8 字段）。
- **CLI**（26 条命令）：`serve` / `help` / `version` 三个平台命令，
  以及 `bootstrap` / `health` / `routes` / `template.*` / `entry.*` / `export.*` / `setting.*` / `skill.*`。
- **HTTP API**：由 action 声明同源编译，路由按「字面量段优先」排序（`/api/templates/templates`
  不会被 `/api/templates/:ref` 遮蔽）。写操作校验 `Origin`。
- **Web 面板**：条目模板动态 tab、按分组渲染的字段表单、PATCH 语义保存（只发改动过的字段）、
  密文字段一键揭示、完整度与未填清单、派生式 CLI 提示、页内 toast / dialog / 错误边界。
- **密文存储**：敏感字段 AES-256-GCM 落盘，密钥来源支持 `NX_SK_PASSPHRASE`（scrypt + 盐）
  或本机 `~/.vaultkey`；密文带密钥指纹 `kid`，换来源时给明确的 `BLOCKED` 而不是乱码。
  打码值原样回传会被识别为「不修改」，直接写入打码占位会被拒绝。
- **整体导出**：JSON + Markdown，支持按条目模板、指定目录、`--dry-run`；凭据默认打码，
  `--with-secrets` 才出明文并在导出文件里标记 `withSecrets`。
- **快照与回滚**：每次破坏性写入前整库快照到 `~/nx-sk/backup/`（最多 20 份）。
- **损坏保护**：`store.json` 解析失败先改名为 `.corrupt-<时间戳>.json`，不静默覆盖。
- **内置 skill**：`skill install` 装到 `~/.claude/skills`（三态，不静默覆盖），
  `skill get` 输出「prefix → 文档 → install 状态」三段，`--json` 为四元契约。
- **测试**：40 项单测（含一致性断言：模块目录 ↔ 注册表 ↔ 前端视图表 ↔ 视图里的 `/api` 字面量、
  CRUD 五操作与路由形状、CLI 路径可解析回自身、eslint 互依禁列覆盖、文档漂移防护、
  装载期自检的负向反证）+ 56 项端到端冒烟断言。

### Notes

- 数据默认落在 `~/nx-sk/`（骨架 ref 的默认是 `~/.<主题名>/`，本实现按项目要求改成可见目录）。
- 存储路径支持 `NX_SK_HOME` / `NX_SK_STORE` 覆盖 —— **不是可选项**：没有它测试会写脏真实数据。
- eslint 的模块互依禁列是**逐模块枚举**的：新增模块必须补一行，漏补是静默的
  （已由 `tests/unit/consistency.test.mjs` 兜住）。



