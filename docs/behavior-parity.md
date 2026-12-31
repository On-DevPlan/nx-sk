# 行为等价清单（重构对账用）

> 硬约束：重构只允许改变**代码组织**，不允许改变**使用体验**。
> 交互、布局、文案、快捷键、空态、错误提示、持久化语义、CLI 输出，全部按本清单对账。
>
> 基线：只读快照 `.claude/repo/project/2026-11-09-09fa9be/`（commit `09fa9be` 的完整拷贝）。
> 每阶段结束必须附：`pnpm lint` / `pnpm typecheck` / `pnpm test`（含 build + smoke + unit）的实际输出摘要，
> 外加本阶段触及条目的逐项核对结果。

---

## 0. 怎么对账

| 阶段 | 额外对账动作 |
| --- | --- |
| P2 字段注册表 | 逐类型填写/保存/回读一遍（14 种），对照 §2.C；`nx-sk template dump` 与基线打码输出逐字节比对 |
| P3 模块注册 | 导航顺序、分组悬浮、隐藏条目模板深链，对照 §2.A、§2.E |
| P4 后端 TS | `nx-sk --help`、`template list`、`entry get`、`export/import` 输出与基线比对；退出码与 stderr 文案 |
| P5 收口 | 全链路手测一遍 §2 全部小节 |

文案对账以**字符级**为准，包括全角括号、「…」（单个省略号字符）、全角空格「　」。

> 路径说明：P6 起前端全部是 `.ts/.tsx`，下文「位置 / 路径」列已改为现行文件名；
> 「证据」列的行号仍沿用迁移前基线文件的编号（改名后行号有偏移，按 `className` / 文案搜索定位）。

---

## 1. 冻结项

1. **文案**：所有按钮、提示、空态、错误、toast、placeholder、title/aria-label。
2. **布局结果**：工具栏顺序、左右栏宽、字段宽窄（wide 字段）、表格栅格、弹层位置策略。
3. **键盘**：Enter / Esc / Alt+↑↓ / Ctrl+Enter / Ctrl+V 的行为与作用域。
4. **空态与加载态**：触发条件、文案、出现的容器。
5. **错误提示**：来源（toast / 块级 / modal）、文案、是否 `bad` 样式。
6. **持久化**：`localStorage` 键 `nx-sk-ui`、只存选择不存数据、`view` 不落盘、`#/<id>` 深链规则。
7. **HTTP / CLI 契约**：响应键集与 CLI 人类可读输出（由 `tests/unit/contract.test.ts` 钉住的部分）。

允许的差异见 §3。

---

## 2. 逐面清单

### A. 外壳（`src/web/frontend/App.tsx`）

| # | 行为 | 证据 |
| --- | --- | --- |
| A1 | 头部：logo + `nx-sk` + `本机个人资源管理器` + `v{version}` + 存储路径（title=`存储目录：…`，可点击复制）+ `刷新数据` | App.jsx:95-111 |
| A2 | 导航顺序：未分组条目模板（`navOrder` 优先，其次 `order`，默认 50）→ 分组（配置顺序）→ 细分隔线 → 静态工具（order） | App.jsx:23-52,116-134 |
| A3 | 条目模板 tab 显示条目数角标；静态工具 tab 不显示角标 | App.jsx:117-132 |
| A4 | `navHidden` 只隐藏入口；`#/条目模板id` 直达仍然渲染 | App.jsx:27-28 |
| A5 | 分组 hover 展开延迟 130ms、离开收起延迟 180ms；`(hover: hover)` 才启用 hover | App.jsx:172-180,203-215 |
| A6 | 分组同一时刻只开一个；外点 `pointerdown` 关闭；Esc 关闭；点击 pill 切换 | App.jsx:86-88,227-237,246-256 |
| A7 | 分组角标 = 组内条目模板数；title=`{组名}：{n} 个条目模板`；展开行显示各自条目数 | App.jsx:195-197,251,267 |
| A8 | 深链 `#/<id>` 优先；0.30.0 起支持 `#/<id>?entry=<条目id>`（选中该条，peek 菜单「新标签页」用）；兜底选出的 tab **不**补 hash；hashchange 写回 `ui.view` / `ui.entry` | App.jsx:8-12,63-83 |
| A9 | 空态：导航无条目「正在装载…」；boot 前「正在装载…」；懒加载「加载中…」 | App.jsx:133,144,147 |
| A10 | boot 失败：块级「读不到后端上下文」+ 原始错误 + hint「确认 nx-sk serve 正在运行；或点右上角「刷新数据」重试。」 | App.jsx:137-143 |
| A11 | 视图崩溃：ErrorBoundary「这个视图崩了」+ message + hint「切到别的 tab 仍然可用；修好之后本页会自愈。」 | components/ui.tsx:50-60 |
| A12 | toast 2600ms 自动消失；`bad` 用红样式 | store.tsx:67-71 |
| A13 | 弹窗：Esc 关闭；点遮罩空白关闭；标题「确认」/「危险操作」；按钮「取消」「确定」（可覆盖） | components/ui.tsx:74-126 |

### B. 条目模板详情（`src/web/frontend/modules/entries/view.tsx`）

| # | 行为 | 证据 |
| --- | --- | --- |
| B1 | 工具栏：标题、id Tag、`{count} 条 / {fields} 字段`、描述、`打码显示（投屏/截图时用）`、`刷新`、`更多`、`新建条目` | view.jsx:392-427 |
| B2 | 「更多」三项：`导出选中 N 条（含凭据）`/`导出 ZIP（含凭据）`、对应「打码」、`导入 ZIP…` | view.jsx:402-413 |
| B3 | 左右栏：默认 300px，拖动范围 240–560，双击分隔条恢复 300，松手才落盘 `ui.listW` | view.jsx:56-90,473-478 |
| B4 | 列表头：全选（title「全选 / 取消全选（只影响导出与批量操作）」）、`已选 N / M` + `清空` | view.jsx:432-441 |
| B5 | 每条：勾选框、标题（空显示「（无名）」）、shortcut 字段的 `N 组 · M 条`（0.30.0 补，title=`字段名：N 组 · M 条`）、完整度 `N%` 或 `已填满`、`⧉` 复制条目定位 | view.jsx:443-467 |
| B6 | 复制定位文本含条目模板/条目 id 与 `nx-sk entry get …`、`nx-sk entry update …` 两行命令；失败时回退 execCommand 并去掉「贴给 agent 即可」 | view.jsx:16-22,248-264 |
| B7 | 条目头：面包屑（可点复制）、id、`完整度 N%`、`N 处改动未保存`、`保存` | view.jsx:487-506 |
| B8 | 标题输入：label 取 `titleLabel`，默认「名称」 | view.jsx:510-518 |
| B9 | 「＋ 直接加字段」默认收起；Enter 写入；按钮在无 `=` 时禁用；错误文案两条 | view.jsx:204-216,521-534 |
| B10 | 底部：`保存（N 处改动）`、`放弃改动`、`删除条目`；missing/skipped 提示的截断（5/6 + `…`） | view.jsx:546-556 |
| B11 | 保存无改动 → toast「没有改动」；成功 →「已保存 N 处改动」（任务 #110：同一条提示只留一条，就地换文案；右下角最多 3 条，普通提示不拦点击） | view.jsx:180-189 |
| B12 | 有未保存改动时注册 `beforeunload` | view.jsx:193-202 |
| B13 | 结构树拖拽：拖一次 = 一次 `block-move`（换序/移入/并排），服务端返回即真相；旧「版式 700ms 防抖」随 v12 退役 | view.jsx:148-167（历史） |
| B14 | ZIP 导出 toast：含凭据「开始下载（含凭据，请妥善保管）」/ 打码「开始下载（凭据已打码）」 | view.jsx:267-281 |
| B15 | 导入：明文先试 → 缺口令再弹口令；口令 modal 标题 `这个包已加密 · {文件名}`，按钮 `取消` / `解密中…`/`打开预览` | view.jsx:283-334,568-593 |
| B16 | 导入预览：来源→目标、导出时间、含凭据/打码、条目/新增/冲突/附件、将补字段、冲突明细、三种冲突处理单选、warnings | view.jsx:595-657 |
| B17 | 导入完成 toast：`导入完成：新增 X，另存 Y，覆盖 Z，跳过 W` | view.jsx:336-355 |
| B18 | 整个条目模板区可拖入 ZIP，遮罩文案「松开导入条目模板 ZIP」 | view.jsx:359-368,564-566 |
| B19 | 空态：无条目「还没有条目。点右上角「新建条目」，或用 CLI：nx-sk entry add --template {id} --set ...」；未选条目「左边选一条，或新建一条」 | view.jsx:468,482 |
| B20 | 读失败：块级「条目模板读不到」+ 错误 + hint「如果这个条目模板刚被删掉，切到「条目模板」tab 看看现有条目模板。」 | view.jsx:370-378 |
| B21 | 加载中/无数据：「加载中…」/「暂无数据」 | view.jsx:379 |

### C. 字段控件（P2 核心，`components/fieldEditor.tsx`）

所有控件都吃 `{ def, value, onChange }`；`FieldControl` 对 `null/undefined` 先归一为 `''`（`fieldEditor.tsx` 的 `FieldControl`）。
控件分派自 P2-B 起是 `fields/index.ts` 的 `FIELD_CONTROLS`（一种类型一个 `.tsx`），运行时 `?? TextControl`。

| 类型 | 控件与可见行为 | 证据 |
| --- | --- | --- |
| `text` | `<input type="text">`，值 `String(v)` | components/fields/text.tsx |
| `number` | `<input type="number">` | components/fields/number.tsx |
| `date` | `<input type="date">` | components/fields/date.tsx |
| `month` | `<input type="month">` | components/fields/month.tsx |
| `textarea` | 自适应高度 textarea，`minRows=2`，无 placeholder，`resize:none`、`overflow:hidden` | components/fields/textarea.tsx + autoTextarea.tsx |
| `bool` | checkbox + 文本「是」/「否」；真值判定 `true`/`'true'`/`'是'` | components/fields/bool.tsx |
| `select` | 首项「（未填写）」；当前值不在候选时追加 `{值}（当前值，不在候选里）`，选中它写入空串 | components/fields/select.tsx |
| `tags` | 显示 `join('、')`；输入按 `[,，、;；]+` 拆分、trim、去空；placeholder 带 `maxItems` | components/fields/tags.tsx |
| `secret` | `type="text"`，placeholder「密文落盘；原样保留占位则视为不修改」，**唯一**透传 `disabled` 的控件 | components/fields/secret.tsx |
| `entrylist` | 列头（`密文` tag）+ 行输入；`ui.mask` 时敏感列为 password；`＋ 添加一行`；行尾 `⠿` 拖拽 + `×` 删除；无子字段时给专门提示；底部「N 行 / 还没有行　·　变长，空行保存时自动剔除　·　拖 ⠿ 可调顺序」 | components/fields/entrylist.tsx |
| `table` | 见 §2.D | components/fields/table.tsx（P3.5 起自包含；原 tableField.jsx 已删除） |
| `source` | `SourceControl`（引用/文本两种形态；文本 Ctrl+Enter 入袋；Esc 关闭弹层） | components/fields/source.tsx:583（控件本体 :525；抽屉 :68；Ctrl+Enter :365；Esc :538） |
| `shortcut` | `ShortcutControl`：折叠条只显示「N 组 / N 条」与各组计数；`详细` 打开 `peek` 面板（默认 fullpage，可切 center/side）。面板 = 左分组目录 + 右快捷键表（按键/说明/条件/编辑/删）+ 底部键盘图；录入时直接按组合键，键位图点亮；Esc 由 `peek` 统一关闭。0.30.0 起头部改为「打开方式」菜单（侧边预览/居中预览/整页/新标签页/编辑默认视图），默认形态可持久化；条目列表行同步显示 `N 组 · M 条` | components/fields/shortcut.tsx |
| `file` | 多值附件列表；缺失引用提示「引用的附件已不存在（id）—— 重新上传，或移除。」；>5 行显示「展开全部 / 收起到 5 行」；「从附件库选…」「上传文件」「附件中心」；picker 搜索与空态；`maxItems` 上限提示；支持拖拽上传 | components/fields/file.tsx |
| `md` | 任务 #159 起为**单面实时编辑**（CodeMirror 6 + live preview 装饰）：标题按级放大、粗体/斜体/行内代码/链接实时生效，光标所在行露出源码、其余行隐藏语法标记；表格光标不在表内时渲染成真 `<table>`（对齐/表头/行内排版，分隔行隐藏），点单元格进入该格源码编辑；图片不在当前行时渲染内联缩略图（点击放大），待办渲染成复选框（点击写回正文 `[x]`）；工具条 `插入图片`、`从附件库插入…`、统计；Ctrl/⌘+点击链接打开、裸 IP 复制；图库仅在有图时出现 | components/fields/md/index.tsx + live.tsx + table.ts |

共同约定：

- `def.hint` 在每个复杂控件末尾渲染（file/md/entrylist/table）。
- `FieldGroup` 给 `textarea/file/md/entrylist/table/source/shortcut` 加 `wide`（`fieldEditor.tsx`）。
- 字段标签区：`label` + 敏感 `密文` tag + `def.fill` 策略 tag（`fillLabel || fill`）+ `key`（`fieldEditor.tsx`）。
- 未知类型：落到 `controlOf()` 的 `?? TextControl`（`fields/index.ts`）——见 §4-D2。

### D. 表格字段（`components/fields/table/`，任务 #208 起拆成目录）

> #208 起 `table` 字段升级为高级多维表格（清单见 `docs/table-multidim-acceptance.md`）：
> 主页面 = 视图标签栏 + 工具条 8 入口 + 表格/表尾统计；列表浮层（`components/ui/popover.tsx` 共用壳 +
> `fieldConfig / filterPanel / sortPanel / groupPanel / viewPanels`）；记录详情 = Peek 子页列视图
> （`recordPeek / recordDetail`）；视图纯函数在 `src/shared/fields/table/view.ts`。D1–D11 逐条保留：

| # | 行为 | 证据 |
| --- | --- | --- |
| D1 | 单元格键盘：Enter 下移同列，末行则新建一行并聚焦；Alt+↑/↓ 同列上下移动 | `table/index.tsx` enterFrom / arrowFrom；`table/grid.tsx` CellInput 绑定 |
| D2 | 单元格控件：bool checkbox（`是/否` title）、select（「（未选）」+ 非法值「（不在候选里）」）、number、date、month、其余 text；敏感列在打码态用 password | `table/ui.tsx` CellInput（主表与记录详情共用） |
| D3 | 表头：16×16 类型图标（B8 登记进 `asset/icon`）、列名、`密` 标记、`⋯` 列设置（打开同一张属性卡，C1）、末尾 `＋` 加列；拖表头移动列；右边界可拖列宽、双击恢复默认（A7）（#214 起表头不再渲染单位 chip） | `table/grid.tsx` 表头段 |
| D4 | 列菜单全部项与文案（标题 / 字段类型 / key / 公式 / 默认值 / 选项 / 统计 / 密文 / 左移 / 右移 / 左右插入 / 复制属性 / 删除属性；#214 起去掉「单位」输入，`unit` 仅兼容旧数据 / CLI）——列头 `⋯` 与字段配置列表行尾 `⋯` 同一份动作（含二次确认删除；选项输入不再触发未定义标识符） | `table/fieldConfig.tsx` 属性卡 + 行尾菜单 |
| D5 | 改列 key 连值一起搬（视图里的 hiddenFields / sorts / filter / group / colors 与编组引用一起搬）；key 删空忽略；删列连值一起删（视图里的引用同步清掉） | `table/index.tsx` patchColumn / removeColumn |
| D6 | 行：行号、`⋮` 行菜单（打开记录 / 上方插入 / 下方插入 / 复制 / 删除）、拖拽把手（筛选 / 排序 / 分组生效时不拖、title 说明） | `table/grid.tsx` + `chrome.tsx` RowMenu |
| D7 | 统计行默认开启；总开关关闭写 `summary:false`（开关挪进视图配置面板）；统计方式 11 个选项（按类型自动 + 不统计 + 9 种聚合）；统计随筛选后的可见行走（E4） | `table/viewPanels.tsx` + `shared/fields/table/view.ts` applyView |
| D8 | 公式错误：格子显示 `#错误`，title 带错误；底部最多 3 条 + 「另有 N 处」 | `table/grid.tsx` + `table/index.tsx` 错误条 |
| D9 | 空态：无列「这张表还没有列。先「添加列」，或一次把整份数据写进来（CLI 的 columns + rows）。」+ `＋ 添加列`；无行「还没有行」；筛选无命中「没有符合筛选条件的行」 | `table/grid.tsx` |
| D10 | 弹层：点外关闭、Esc 关闭（捕获阶段；有二级时先退一级）、靠近底部自动上翻、Tab 焦点圈在浮层内、关闭归还焦点（B1–B9） | `components/ui/popover.tsx` |
| D11 | 已知缺陷已修：旧列选项输入触发的未定义标识符 `setOptsTick` 已随列属性卡重写删除 | `table/fieldConfig.tsx`（无 `setOptsTick`） |
| D12 | 任务 #210 视觉与交互增量：网格 / 胶囊 / 浮层 / 菜单 / 下拉样式照飞书实测值（见 `docs/table-multidim-acceptance.md` §P）；字段列表一级无标题栏、行尾 ⋯ 弹出贴行上下文菜单（编辑 / 创建编组 / 删除 置顶置底，六项动作不变）；× 只在激活的单选格可点；行号不吃指针事件（修 `⋮` 点不到）；双击行非控件区打开该行 Peek；记录详情改单列堆叠（主表 D2 文案不变） | `table/table.css`、`table/fieldConfig.tsx`、`table/ui.tsx`、`table/recordDetail.tsx`、`table/grid.tsx`、`ui/popover.tsx` |
| D13 | 任务 #211 细节复刻：主表单选胶囊 20/12（编辑态 24/13）；行 hover `#F2F3F5` + 首列工具条（标题 / 打开记录 / 下方插入）；行号区无右分隔线、行号 12px；添加行只留 `＋`；分组段首 16px 带 + 组头 20 胶囊 +「N 条记录」；字段列表行距 44、搜索 39 带下分隔线、placeholder「搜索」（aria-label 仍「搜索字段」）、footer 无分隔线、图标 16px 与横向 `⋯`；下拉选中项灰底 `#EDEEF0` 无对勾、打开不预选第一行；日期格静息不露日历按钮；视图 tab 白底描边 + 蓝图标；浮层圆角 12 / 控件 32 高（见 `docs/table-multidim-acceptance.md` §Q） | `table/table.css`、`table/grid.tsx`、`table/ui.tsx`、`table/fieldConfig.tsx`、`ui/popover.tsx`、`asset/icon/index.tsx` |

### E. 条目模板管理（`src/web/frontend/modules/templates/view.tsx`）

| # | 行为 | 证据 |
| --- | --- | --- |
| E1 | 工具栏：`条目模板`、`{count} 个 · {totalEntries} 条条目`、搜索、`更多`（展开全部 / 收起全部 / 刷新 / 导入 ZIP / 批量删除…）、`新建条目模板` | :458-500 |
| E2 | 树：条目模板行（展开箭头、标题/id/template/描述、N 字段 · N 条目、行尾单个「更多」菜单：改名/编辑字段与结构/信息/删除）；条目行（标题、id、完整度、×）。勾选框只在「批量删除」模式出现 | :531-756 |
| E3 | 批量模式：勾条目模板 = 只选模板；勾条目不影响模板；三态用原生 `indeterminate`；退出/删除完成清空选择 | :197-237,504-523 |
| E4 | 搜索：条目模板命中整棵保留；仅条目命中时只留命中项并 `forcedOpen`；清空恢复原展开态 | :70-83 |
| E5 | 展开态持久化到 `ui.treeOpen` | :45-46,85-91 |
| E6 | 批量删除条：未选中时只显示说明；删除确认含 detail，超 1600 字符截断 | :411-431,148-163 |
| E7 | 新建 modal：id 校验正则与错误文案、模板下拉、排序、描述；`创建` | :639-675 |
| E8 | 编辑 modal：条目模板属性、同步模板字段、分组增删改序（内置组不可删、非空组不可删）、字段字典（key 只读、类型下拉、分组、hint、fill 策略、上下移、删除）、新增字段（entrylist/table 列编辑） | :725-1199 |
| E9 | 全部 toast 文案（创建/更新/新增字段/同步/删字段/改组等） | :224-325 |
| E10 | 空态：无条目模板、搜索无结果、组内无字段、无字段、无分组、未声明分组、条目模板无条目 | :456-464,632,858,909,932,935 |

### F. 其它页面（触及才逐项对账）

| 页面 | 必查要点 |
| --- | --- |
| `modules/files/view.tsx` | 分页、筛选片、未引用清理、缺失原位置提示、重命名/移动、分页删空回退 |
| `modules/export/view.tsx` + `components/transferPanel.tsx` | 条目树多选 / 勾父带子树 / 行内快速导出、口令（两次输入）、导入预览、冲突策略、`Empty`/空态 |
| `modules/settings/view.tsx` | 默认条目模板、自动保存、历史保留、存储信息、全量备份（复用 transfer 面板）、密钥与面板信息 |
| `modules/entries/kvTable.tsx` | 一行一键值；Enter 失焦提交；新增键名校验；删除确认；空态 |
| `components/fields/source.tsx` | 引用 vs 文本、Ctrl+Enter 入袋、Esc 关闭、图片粘贴、焦点归还 |
| `components/blockBoard.tsx` | 拖拽/缩放布局、`reconcileLayout` 对齐、空态「这个条目模板还没有可显示的字段。」 |
| `components/lightbox.tsx` | Esc 关闭、滚轮缩放、拖动 |

### G. CLI 与后端可见契约

| # | 行为 | 证据 |
| --- | --- | --- |
| G1 | 入口异常统一 `nx-sk: {message}` 写 stderr，退出码 1；`NX_SK_DEBUG` 才打 stack；dist 缺失时提示 `pnpm build` | bin/nx-sk.mjs |
| G2 | `--help`、子命令 help、`--json` 输出形状 | `src/runtime/cli.ts` + `tests/unit/contract.test.ts` |
| G3 | 响应键集：bootstrap / template dump / entry list / entry get / file list | tests/unit/contract.test.ts |
| G4 | `template dump` 打码输出与基线逐字节一致（P2 验收） | `src/core/render.ts` |
| G5 | 错误码与 HTTP 状态映射不变 | `src/core/errors.ts`、`src/runtime/api.ts` |
| G6 | 命令清单与 CLI 提示（`boot.commands` → `CliHints`）不变 | components/ui.tsx:131-148 |

---

## 3. 显式允许的差异

1. 文件扩展名、目录内文件拆分（`.js/.jsx` → `.ts/.tsx`）、类型注解、`import type`。
2. DOM 包裹层与 class 名称的**内部**调整，前提是渲染结果的布局、层级、间距不变。
3. 新增测试、脚本、文档。
4. `engines.node`、`bin` shim、发布产物形态（已批准）。
5. 编译期新增的错误（例如漏写控件）——这是设计目标，不是行为变化。

不允许用「顺手优化」解释任何差异：文案改一个字、placeholder 改标点、按钮顺序变化、空态消失，都算违规。

---

## 4. 待裁决（不自行修）

### D1. `setOptsTick` 未定义（缺陷）

- 位置：`src/web/frontend/components/fields/table.tsx:624`（P3.5 前为 `components/tableField.jsx:583`，同一处代码）
- 现象：在表格列菜单里编辑「下拉框」的选项时执行 `setOptsTick((n) => n + 1)`，该标识符全仓库只出现这一处 → `ReferenceError`。
- **实测结论（静态确认，P2 未修）**：这是 `onChange` 事件处理器里的异常，React 的错误边界**不捕获**事件处理器异常
  （`ErrorBoundary` 只管渲染期，见 `components/ui.jsx:40`），所以**不会**整页变成「这个视图崩了」。
  因为 `patchColumn` 在抛错之前已经执行，选项状态与界面都**照常更新**；每次按键在控制台留一条未捕获 `ReferenceError`。
  影响范围仅此一个输入框，可恢复（刷新并非必需），属于「噪音级」缺陷。
- 基线对照：只读快照同文件同行为同一内容 → **重构前就存在**，不是本次引入。
- 选项：
  - (a) 严格 1:1 迁移，保留缺陷，另开 issue；
  - (b) 作为独立缺陷修复提交（与 P1.5 同性质），补一条测试。
- **默认按 (a) 执行，等确认。**

### D2. 未知字段类型的兜底

- 位置：`src/web/frontend/components/fields/index.ts` 的 `controlOf()`（P2-B 前为 `fieldEditor.jsx:703` 的最终 `<input type="text">`）。
- 设计文档（`design-intent.md` §3）要求删除兜底、改为 `Record<FieldType, Control>` 查表。
- 冲突点：编译期穷举只能保证「14 种已知类型都有控件」，挡不住**存量数据里出现未知 type**（手改 `store.json`、降级安装）。直接查表会从「退化成文本框」变成「渲染 undefined 组件报错」，属于可见行为变化。
- 建议：保留运行时兜底（`FIELD_CONTROLS[type] ?? TextControl`），编译期穷举仍然是硬约束；这样两者都不牺牲。
- **裁决（已采纳）**：两条同时满足——`FIELD_CONTROLS` 用 `Record<FieldType, Control>` 编译期穷举，运行时 `?? TextControl` 兜底，**不删兜底**。

### D3. 顶层 `select` 写入不校验

- 位置：`src/modules/entries/service.ts` 的 `normalizeValue`（无 `select` 分支）。
- 设计文档把它列为三次事故之一；但「修」= 以前能写入任意字符串，之后被拒绝 → **行为变化**。
- 选项：(a) 本次不修，仅补测试钉住现状；(b) 单独立项修复。
- **裁决：维持现状**，只补测试固定当前行为（`tests/unit/fields.test.ts` 的「顶层 select 写入不校验候选」）。

### D4. `transfer.plainValues` 缺 `table` 分支

- 位置：`src/modules/transfer/service.ts`。
- 已在计划中列为 P1.5 独立修复（导出含敏感列的表格时密文出包）。
- 这是**已批准的缺陷修复**，单独提交、单独汇报；除此之外不改语义。
- **已修复（`fc4b9e2`，单独提交，只含 transfer/service.js 与该用例）**。用例：
  `tests/unit/transfer.test.mjs` 的「表格的敏感列在导出包里是明文」——建带敏感列的表格 → 导出 → 断言 manifest 里是明文；
  同时先断言落盘仍是密文，避免在「本来就没加密」时假通过（临时关掉修复分支时该用例确实变红，已实测）。

### D5. `disabled` 只对 `secret` 生效

- 现状：`FieldControl` 收到 `disabled` 只传给 secret；其它控件忽略。
- 看起来像遗漏，但统一后会让某些场景从「可编辑」变成「不可编辑」，属于行为变化。
- **保持现状。**

---

## 5. 对账记录

| 阶段 | lint | typecheck | unit | build | smoke | 本清单核对 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P0 | 0 error | `tsc -b` 通过 | — | — | — | — | 通过 |
| P1 | 0 error | 通过 | 350 pass / 0 fail | — | — | — | 通过 |
| P1 后 / P2 前（本轮全量） | 0 error | 通过 | 350 pass / 0 fail（2.12s） | 350 modules，1.88s | 137 项断言全过 | 文档阶段，未改行为 | 通过 |
| P2-A | 0 error | `tsc -b` 通过 | 360 pass / 0 fail（2.34s，新增 `fields.test.ts` 9 条 + transfer 1 条） | 350 modules，1.64s | 137 项断言全过 | §2.G3 / G4 / §2.C / §2.D1 / §2.D4 | 通过 |
| P2-B | 0 error | 退出 0；故意漏 `table` 时 `error TS2741: Property 'table' is missing ... Record<...14 键..., Control>`，恢复后 0 | 360 pass / 0 fail（2.24s） | 成功（1.64s） | 137 项断言全过 | §2.C 全部（14 个控件逐一落到 `.tsx`；基线可见中文 101 段 → 新代码缺失 0 段）；§2.D 未触及（`tableField.jsx` 原样，仅加注册入口）；§2.G3/G4（`valueLines` / `entryGet` 附件解析改走 `format`/`refs`，smoke 全过）；§4-D2 保留 `?? TextControl` | 通过 |
| P3 | 0 error | `tsc -b` 通过 | 366 pass / 0 fail | 成功 | 137 项断言全过 | §2.A / §2.E（导航顺序、分组交互、隐藏条目模板深链、条目模板管理树/搜索/批量删） | 通过 |
| P3.5 | 0 error | `tsc -b` 通过；类型擦除后与基线同管线 diff：source 12 行差（7 条 import 路径 + `onToggleTask={undefined}` + `SourceControl` 入口），table 7 行差（3 条 import + `className` 书写位置 + 控件改名 + 去掉默认导出） | 366 pass / 0 fail（2.48s） | 成功（1.59s） | 137 项断言全过 | §2.C 的 `source` / `table` 两行 + §2.D1–D11 逐条；机械对账：中文可见片段 40+74=114 段缺失 0 / 新增 0，`className` 记号 49+73 集合双向一致；真机走查（`pnpm dev` + 求职条目模板）：表头 `⋮`/合计行/`＋ 新建一行`/`统计行`/空态「还没有行」可见，source 折叠条 → 抽屉「＋ 选择文件」「新的一条（markdown）」「插入图片」、placeholder 含「Ctrl+Enter 入袋」、「加入（Ctrl+Enter）」可见，Esc 关闭且焦点回到折叠条。列设置弹层用 DOM 派发点击打开并核对：列名「项目」、key「item」、类型「文本」、统计「按类型自动」、密文未勾选、六项动作齐全、首列「左移」禁用；Escape 与点外（`pointerdown`）均关闭（`[role=dialog]` 计数 1→0）。鼠标/`browser_press_key` 走不通是自动化输入通道未送达页面（DOM 派发即通过） | 通过 |
| P4 | 0 error | `tsc -b` 通过 | 366 pass / 0 fail | 364 modules | 137 项断言全过 | §2.G（`--help` / `template list` / `entry get` / `export`/`import` 输出与退出码逐项比对） | 通过（`.ts` 直跑阶段） |
| P5 | 0 error | `tsc -b` 通过 | 366 pass / 0 fail | 364 modules | 137 项断言全过 | §2 全部小节 + 真机走查 | 通过（dist 发布形态；详见下方 P5 走查记录） |
| P6 | 0 error | `tsc -b` 退出 0（已撤 `allowJs` / `checkJs`） | 366 pass / 0 fail | 364 modules | 137 项断言全过 | §2 全部小节 + 真机走查 | 通过（前端 27 个文件全部 `.ts/.tsx`，`any` 121 处集中在外数据边界与既有字段控件；详见下方 P6 走查记录） |
| 0.29.0 | 0 error（5 warning 来自本轮之外的 line-budget 规则） | `tsc -b` 通过 | 376 pass / 0 fail | 368 modules | 137 项断言全过 | `shortcut` 控件 + `peek` 三态 + `source` 迁移；真实浏览器 57 项断言 | 通过（详见下方 0.29.0 走查记录） |
| 0.30.0 | 0 error / 0 warning | `tsc -b` 通过 | 369 pass / 0 fail | 368 modules | 137 项断言全过 | 「打开方式」菜单 + 深链 + 默认视图；`#5` 列表计数/全屏空白/表格容差；真实浏览器 50 项断言 | 通过（详见下方 0.30.0 走查记录） |
| 0.31.0 | 0 error / 0 warning | `tsc -b` 通过 | 370 pass / 0 fail | 368 modules | 137 项断言全过 | `shortcut` 面板按参考实现 1:1 复刻 + TOML 导入 + store 首次播种落盘；真实浏览器 35 项断言 | 通过（详见下方 0.31.0 走查记录） |

### P5 真机走查记录（2026-11-09）

环境：`pnpm build` 后的 `dist/` 起 `serve`，浏览器访问 `http://127.0.0.1:7888`（home 为真实数据的临时拷贝，未改线上）。

| 页面 / 场景 | 结果 | 控制台 error |
| --- | --- | --- |
| 条目模板列表（demo §字段样例 1 条 / 14 字段，真实数据副本上另验项目经历 2 条 / 9 字段）→ 打开条目编辑 | 列表、字段输入框、面包屑齐全 | 0 |
| 条目增删改（新建 → 保存 → 删除） | 新建后列表 1→2 条，删除确认弹层文案完整（「删除条目「P5 走查临时条目」？删除不可恢复…」），确认后回到 1 条；（视口 0x0 下未捕获 toast 文案，状态变化即证据） | 0 |
| 14 种字段控件逐个可编辑（text/textarea/number/date/month/bool/select/tags/secret/entrylist/table/source/file/md） | 14 个控件全部识别；文本/数字/日期/月份/下拉/标签可输入，布尔可切换，表格可加行，`source` 抽屉可开 | 0 |
| 表格：列设置弹层 / 键盘移动 / 统计行 | 列菜单项齐全（列名/key/类型/统计/密文 + 左移/右移/插入/复制/删除），Esc 关闭（dialog 1→0）；Enter 下移同列实测通过；Alt+↑↓ 按代码是**同列焦点移动**（`arrowFrom → focusCell`），自动化仅复验到 Enter，Alt 分支按代码走查确认；统计行「合计 1/2 7 1400 元」「完成率 50%」 | 0（列选项输入触发的 `setOptsTick` 为已知缺陷 D1，未修） |
| 资料袋（source 抽屉） | 折叠条「▸ 原始资料 0（空）整理前先乱入这里」→ 抽屉含「＋ 选择文件」「新的一条（markdown）」「Ctrl+Enter 入袋」，Esc 关闭 | 0 |
| 附件（files 页） | 空态 → CLI 导入 2 个附件后列表显示 2 条；「编辑附件」弹层预填原名，Esc 关闭 | 0 |
| 导出 / 导入 | 「导出 ZIP」点击后发出 `POST /api/bundle/export.zip`；导入往返由 smoke 的 export→import 用例覆盖，未在浏览器里走完整导入 | 0 |
| 设置页导航 | 「本机配置与运行状态」「条目模板管理」「存储与运行」等分区齐全，切回「字段样例」后 URL → `#/demo` 且列表正常 | 0 |
| 深链 `#/demo` / 未知 id `#/no-such-template` | 深链直达渲染；未知 id **保持原视图且不改写 URL**（与 `App.tsx` 注释「刻意不补 hash」一致），无白屏 | 0 |

### P6 真机走查记录（2026-11-09）

环境：`pnpm build` 后的 `dist/` 起 `serve`（`http://127.0.0.1:7891`），home 指向临时目录 `D:\Temp\nxsk-p6-walk`（demo「字段样例」1 条 / 14 字段），未触碰真实数据。

| 页面 / 场景 | 结果 | 控制台 error |
| --- | --- | --- |
| `#/demo` 条目编辑 | 14 个字段块全部渲染，标题/日期/数字等输入框可编辑，面包屑与保存按钮齐全 | 0 |
| 资料袋（source 抽屉） | 折叠条「▸ 原始资料 0（空）整理前先乱入这里」→ 点击展开，抽屉含「＋ 选择文件」「新的一条（markdown）」 | 0 |
| 条目模板编辑弹层（`#/templates`） | 字段字典 14 项齐全；新增字段把类型切到「表格」后出现「列 key / 列名 / 列类型」行；关闭弹层正常 | 0 |
| 表格列设置弹层 | 真实鼠标点击仍未命中（与 P3.5 相同），用 DOM 派发点表头最后一个 `⋮` 成功：弹层含列名与 key；Esc 后 `[role=dialog]` 计数 0 | 0 |
| `#/files` 附件页 | 空态「0 个 · 0 B」与上传入口正常 | 0 |
| `#/export` 导出导入 | 条目树默认展开顶层；「全选 / 清空」、口令、导出 ZIP 与行内快捷导出齐全；未实际触发下载 | 0 |
| `#/settings` | 默认行为 / 存储与运行 / 全量备份 / 密钥 / 面板与 CLI 分区齐全；全量备份页显示全部条目范围 | 0 |
| 深链兜底 `#/<不存在>` | 回落到「字段样例」，不白屏 | 0 |

> 说明：其中一次会话在根文档导航上留下过一条 `net::ERR_ABORTED http://127.0.0.1:7891/`；换一次干净加载后控制台与网络列表均为空，判定为导航中断而非应用异常，未复现。

### 0.29.0 走查记录（2026-11-10）

环境：`pnpm build` 后的 `dist/` 起 `serve --port 7899`，home 指向临时目录 `D:\Temp\nxsk-review`；
Playwright（`playwright-core` + 本机 Chrome，1280×900）真实点击/按键，57 项断言全过，控制台 error 与失败请求均为 0。

| 场景 | 结果 | error |
| --- | --- | --- |
| 折叠条计数 | 「2 组 / 5 条 / 全局 × 2 · 列表 × 3」；分组目录逐项 `2`、`3`；面板头 `2 组 · 5 条` | 0 |
| `详细` 默认形态 | fullpage 1280×900，`role=dialog` + `aria-modal=true` | 0 |
| 三态几何 | center 900×774 居中；side 589px（46vw）贴右、`top/right/bottom=0`、`z-index=45`、`side-in` 动画、阴影、1px 左边框、不锁背景滚动 | 0 |
| 遮罩 / Esc / 焦点归还 | 点遮罩与 Esc 均关闭；焦点回到「详细」或 `source-strip`；Tab 末→首、Shift+Tab 首→末 | 0 |
| 表格与键盘图 | 三态下前三列均单行（33px），表头与数据列 x 坐标一致；side 无横向滚动（420/420）；fullpage 表格与键盘图间距 0；「加组」紧跟分组列表 | 0 |
| 录入 / 增删 / 校验 | 直接按 `Ctrl+Shift+K` 录入；未按键提示「先按组合键」、缺说明提示「说明必填」且保存禁用；悬停点亮 `Ctrl/Shift/K`；保存 2→3 行、删除回 2 行 | 0 |
| `source` 三态 | 默认 side，center 带遮罩与 `aria-modal`，窄屏（800px）side 宽 94vw；遮罩/Esc 关闭后焦点回折叠条 | 0 |
| reduced-motion | 三态 `animation-name` 均为 `none`；页面无横向溢出（1280/1280） | 0 |
| CLI 归一与报错 | `"Ctrl+Alt+P"` 写入后读回 `Ctrl+Alt+P`；坏键位报「认不出键位「Foo」」；缺说明报「第 1 组第 1 条缺少 description（写清这条快捷键做什么）」 | — |

### 0.30.0 走查与像素对照（2026-11-10）

环境与 0.29.0 相同：`dist/` + `serve --port 7899`，home `D:\Temp\nxsk-review`，
Playwright（`playwright-core` + 本机 Chrome，1280×900）真实点击/按键。
本轮 50 项断言全过，控制台 error 与失败请求均为 0；截图见 `D:\Temp\pwtool\shots\peek-menu-notion-parity.png`。

#### 1. 与 Notion「打开方式」截图的逐项对照

附件截图（739×252）按 Windows 125% 缩放换算回 CSS px；下表的「实现」列是浏览器 `getComputedStyle` / `getBoundingClientRect` 实测值。

| 项 | 截图量取 | 换算（÷1.25） | 实现 | 结论 |
| --- | --- | --- | --- | --- |
| 菜单宽 | 270 | 216 | `216px` | 一致 |
| 行高 / 行距 | 40 | 32 | `32px`（5 行全 32） | 一致 |
| 菜单内边距 | 6–7 | 5 | `5px` | 一致 |
| 图标 | 17 视觉 | 13.6（16 盒内） | `16×16` 盒、描边内缩 | 一致 |
| 字号 | ~16 | 12.8 | `13px` | 一致 |
| 图标左距 | 13 | 10.4 | 11（菜单 5 + 行 6） | 一致（±1） |
| 勾选视觉右距 | ~20 | 16 | 盒右距 12 + 图标内缩 ≈14 | 一致（±2） |
| 分隔线 | 1px，左右各内缩 ~3 | 1px | 1px，左右各 7（菜单 5 + 外边距 2） | 内缩略多 4px，静态不显眼 |
| 菜单圆角 | ~8 | 6.4 | `6px` | 一致 |
| 行圆角 | ~5 | 4 | `4px` | 一致 |
| 选中行底色 | `#f1f1ef` | — | `--soft-2` = `#ebedf0` | 映射到单色 token（见下） |
| 悬停底色 | `#f7f7f5` | — | `--soft` = `#f5f6f7` | 映射到单色 token |
| 勾选位置 | 行最右 | — | 行最右 16px 槽位，`aria-checked` 行有勾 | 一致 |
| 菜单与按钮距离 | — | ~6 | `6px` | 一致 |

明示差异（不是测量误差）：

1. **文案中文**：截图是英文 Notion；本项目全中文，采用 Notion 简中译名（侧边预览/居中预览/整页/新标签页/编辑默认视图）。
2. **颜色 token 化**：不引入 Notion 色板，按本项目单色约束映射（`--soft-2` / `--soft` / `--line`），相对层次与截图一致。
3. **二级菜单朝左**：主菜单右对齐在窗口右缘，朝右会溢出，因此 `right: calc(100% + 2px)`。
4. **子菜单箭头**：截图静态态没有箭头；实现只在 hover / 键盘聚焦 / 展开时显示，静态像素对齐。
5. **分隔线内缩**比截图多 4px（截图 ~3，实现 7）。

#### 2. 发现 → 修复 → 复验

| # | 发现 | 修复 | 复验 |
| --- | --- | --- | --- |
| 1 | `shortcut` 面板的「新标签页」不出现：`ShortcutControl` 没接收 `ctx`，拿不到 `sectionId/entryId` | 接 `ctx` 并拼 `#/<条目模板>?entry=<id>` | href 精确等于 `#/demo?entry=e_mw9…`；新标签页打开后该条为选中态 |
| 2 | 「编辑默认视图」悬停已展开，再点击父项会把它关掉（hover 开 + click 切换冲突） | 父项点击改为「只开不关」；收起交给移出/Esc/← | 点击父项后二级保持展开，选「居中预览」立即生效并写盘 |
| 3 | 静态菜单里多了截图没有的二级箭头 | 箭头 `opacity:0`，hover/focus/展开时显示 | 静态截图无箭头，悬停出现 |
| 4 | side 表格 `min-width:420px` 正好顶满 420 可用宽，字体/缩放一变就横向滚动 | 降到 `400px`，留 20px 容差 | `scrollWidth=clientWidth=420`，`420-400=20` |
| 5 | fullpage 下部键盘图贴底、下方单侧空 527px | 键盘图区接管剩余高度并垂直居中（上下 274/277） | 键盘区 726px 高、`canvasBottom=900`、表格与键盘区无额外间隙 |
| 6 | 条目列表行没有 shortcut 数量（#5 漏项） | 行内加 `N 组 · M 条`，title 带字段名 | 「示例条目 … 2 组 · 5 条 …」，title=「快捷键：2 组 · 5 条」 |

#### 3. 三态 / 深链 / 键盘 / 默认视图

| 场景 | 结果 | error |
| --- | --- | --- |
| 菜单结构 | 5 行（3 形态 + 新标签页 + 编辑默认视图）+ 1 条分隔线；`role=menu` / `menuitemradio` | 0 |
| 触发按钮 | 26px 高、`aria-haspopup=menu`、`aria-expanded` 同步；菜单贴按钮下 6px | 0 |
| 键盘 | 打开落在选中项；↑↓/Home/End 循环；→ 进二级、← 退二级；Esc 只关菜单、第二次才关面板；焦点回触发按钮 | 0 |
| 外部点击 | 点面板内部只关菜单，面板保留 | 0 |
| 三态 | side 589×900 贴右无遮罩；center 900×774 居中 + 遮罩；fullpage 1280×900 | 0 |
| 默认视图 | 选「居中预览」→ 当前立即 center + `localStorage['nx-sk-peek-default:shortcut']='center'`；重载后仍 center | 0 |
| 新标签页 | `#/demo?entry=<id>` 新开页选中该条；直接访问该深链同样选中 | 0 |
| 地址同步 | 点条目后（地址已在该条目模板）`replaceState` 补 `?entry=` | 0 |
| source | 默认 side 不变；菜单 / 二级默认项同样工作 | 0 |
| reduced-motion | 三态 `animation-name:none` | 0 |

#### 4. 取舍与验证边界

- **side 下隐藏键盘导航列**是有意为之：side 只有 46vw（1280 下 589px），去掉 168px 分组目录后只剩 ~421px；
  保留 150px 导航列会把键位压到 270px，`Ctrl/Shift` 等长键名会逐字换行。fullpage / center 有足够宽度，导航列保留。
  该列的键位提示不是唯一入口：表格与键盘图仍然可读，录入也不依赖它。此取舍在本轮之前已存在，本轮只补文档。
- **只验 Chromium**：本轮走查只跑了本机 Chrome（Chromium 内核）。Firefox / Safari / 移动端 WebView 未验证；
  代码没有用 Chromium 专有 API（菜单/焦点/`aria` 均为标准 DOM），但**不据此宣称跨浏览器通过**。
- **未验证**：键盘操作系统的 IME 组合键、屏幕阅读器（NVDA/VoiceOver）实际朗读；只做了 DOM 语义与焦点顺序检查。
- 版本号、CHANGELOG、发布校验见本轮提交与 `CHANGELOG.md`。

### 0.31.0 `shortcut` 面板复刻与导入（2026-11-10）

环境与 0.30.0 相同：`dist/` + `serve`，home 为临时目录，Playwright（本机 Chrome，1280×900）真实点击/按键。
本轮 35 项断言全过，控制台 error 与失败请求均为 0；截图见 `D:\Temp\pwtool\shots\shortcut-library-7.png`、
`shortcut-center-8.png`、`shortcut-side-8.png`、`shortcut-import-10.png`。

#### 1. 与参考实现的对照结论

| 项 | 参考实现 | 本实现 | 结论 |
| --- | --- | --- | --- |
| 样式表 | `index.css` | 前 1434 行逐字节一致，仅追加 Peek 内 `height:100%` 一条集成规则 | 一致 |
| 预览默认高度 | `PREVIEW_DEFAULT = 200` | `200` | 一致 |
| 键盘键单位 | 44px，空间不足滚动 | `44px`，同上 | 一致 |
| 新增快捷键 | 表内说明/条件 + 录入弹层（只录组合键与条件） | 同左，允许说明为空 | 一致 |
| 组件结构 | Sidebar / ShortcutTable / Keyboard / CapturePopover / FullscreenCanvas / KeyChip / keymap / keyboardLayout | 逐行对齐，仅改类型名 | 一致 |
| 导入 | `ImportModal` + `import-parser`（粘贴/文件、格式说明、结果汇总） | 原样移植，入口在顶栏 | 一致（见下 2） |

#### 2. 显式差异（均由 nx-sk 的运行环境决定）

1. **登录与保存模式设置未移植**：参考实现由宿主注入 `login` / `settings` 页脚与 `footer` 槽位，
   nx-sk 没有账号体系和服务端保存模式；面板其余部分不受影响。
2. **共享 `FileDropZone` → 原生拖放区**：参考用 Vue 共享层 + `SharedMount` 挂载文件区；nx-sk 无此层，
   改用同视觉的虚线拖放区（`.sl-sl-dropzone`，支持点击/键盘/拖放，扩展名过滤 `.toml`）。
3. **原生 `alert` → 弹窗内提示**：项目不变量禁止 `alert/confirm/prompt`；4 处错误提示改为
   `role="alert"` 的块级提示，文案不变。
4. **`⚠` → “注意”**：项目不变量禁止 U+2600–U+27BF；说明文本语义不变。
5. **全屏画布重置按钮 `⟲` → `1:1`**：同上，规避 emoji 范围字符，行为不变。

#### 3. 三态与交互

| 场景 | 结果 | error |
| --- | --- | --- |
| fullpage 默认 / 面板铺满 | 面板高度等于 Peek body，侧栏 280、表格与预览可拖拽 | 0 |
| center / side | 900×774 居中 + 遮罩；side 46vw 贴右无遮罩，顶栏不换行 | 0 |
| 行悬浮 | 表格行高亮 + 键盘对应键位联动 + tooltip | 0 |
| 键位弹层 | 悬浮/长按/双击打开，Esc 只关弹层不关 Peek | 0 |
| 全屏热力画布 | 缩放/平移/重置/图例，Esc 只关画布 | 0 |
| 导入 | 粘贴 TOML → 解析预览 → 确认 → 新分组入侧栏，总条数 5→6 | 0 |
| 保存落盘 | 编辑组合键后重开面板与服务端回读一致（store 播种修复后不再 404） | 0 |


### 0.48.x `dbdesign` 画布（2026-12-21，任务 #131）

环境：`pnpm build` 后的 `dist/` 起 `serve`，home 为临时目录（`D:\Temp\nx-sk-dbdesign-web-*`），
Playwright（本机 Chrome，1440×950）真实点击 / 拖动。`tests/web-dbdesign.mjs` 15 项断言全过，
控制台 error 与失败请求均为 0。

| 场景 | 结果 | error |
| --- | --- | --- |
| 空态 | 虚线框 + 「载入 RBAC 示例」/「新建空白画布」两个入口（示例只在空画布可载入，不覆盖已有画布） | 0 |
| 载入 RBAC 示例 | 5 张表卡片、4 条外键连线、右侧检查器出现「点一张表或一列」提示 | 0 |
| 点表 | 右侧检查器显示表名 / 表注释 / 列胶囊；评论区列出该表上的评论 | 0 |
| 拖表头 | 拖动中只更新预览，松手写回 `x/y`（网格 20px 吸附），保存后服务端坐标变化 | 0 |
| 选列加外键 | 「加外键」→ 顶部出现连线提示 → 点目标列 → 连线出现、模式退出 | 0 |
| 写评论 | 列上评论默认挂「这一列」，可切「整张表」；Ctrl/⌘ + Enter 提交 | 0 |
| 导出 DDL | 展开后出 PostgreSQL 语句；切方言出 MySQL（反引号 / ENGINE / 内联 COMMENT） | 0 |
| 保存回读 | 关 Peek → 保存 → 服务端值：5 表、方言 mysql、拖动坐标、新评论挂对列、新外键指向目标列 | 0 |
| 刷新 | 摘要卡「5 表 / 12 列」，打开后连线 5 条（4 原有 + 1 新增） | 0 |
| 平移 / 缩放 | 拖空白平移；Ctrl/⌘ + 滚轮以指针为锚点缩放；「适应」按内容铺满 | 0 |


### 0.48.x `mindmap` 思维导图（2026-12-23，任务 #154）

- 依赖：`mind-elixir@6.0.4`（MIT），普通静态 `import`（随条目页按路由懒加载，不进首屏基础包），样式显式引入 `mind-elixir/style.css`，卸载即 `destroy()`；节点树形状沿用 `NodeObj`，不复制第三方源码。
- CLI 与 HTTP 同源（`src/modules/mindmap`）：`mindmap get` / `set` / `import --markdown` / `export`（Markdown 大纲），与面板 Markdown 互转共用 `src/shared/fields/mindmap/index.ts` 的纯函数。
- 主页入口卡报「标题 + N 个节点 · M 层」，画布 / 导入导出 / 复制定位与业务场景全在 Peek 子页；`useFieldPeek` 接 `#/entries?entry=<id>&peek=<字段 key>` 深链。

### 0.48.x `visualize` 可视化卡片（2026-12-23，任务 #160）

- **nx-sk 第一条「执行模型生成的代码」的路径**：值里存一段 HTML 片段，卡片在 **opaque-origin 沙箱 iframe**（`sandbox="allow-scripts"`，不给 `allow-same-origin`）里跑；CSP 与 MiniMax GenUI 同口径，另开 `frame-src https:` / `child-src https:` 允许卡片内嵌 https 网页（`default-src 'none'`、`connect-src 'none'` 仍收紧，只放行几张 CDN 与 data:/blob: 图片；嵌进来的页继承 opaque origin，http / localhost 被拦）。
- 宿主与卡片之间是 **MessagePort + JSON-RPC 2.0**（方法名沿用 `ui/initialize` / `ui/notifications/size-changed` / `minimax/gen-ui/ready` / `minimax/gen-ui/capture-snapshot` / `minimax/gen-ui/export-svg`）：卡片上报尺寸与就绪状态，宿主注入主题令牌（nx-sk 的 `--ink/--paper` 翻译成卡片契约的 `--foreground/--card`），卡片可请求开外链、复制文本、把状态写回字段值。
- 卡片片段的写法契约（`<style>`+标记+`<script>`、颜色只用变量、图表用 `<viz-chart>`、沙箱边界）写在字段的**业务场景**里（`src/shared/fields/visualize/scenario.ts`），用户向文档 `assets/nx-sk/references/B17-可视化卡片.md`。
- 与 `artifact` 的分工写进场景提示词：固定形状走 artifact，形状自由或要交互才写卡片；两者不互相替代。
- 真机回归 `tests/web-visualize.mjs`：断言 iframe 的 sandbox 属性、卡片脚本真的执行（滑块联动）、**卡片读不到宿主页面**（`window.parent.document` 抛错）、尺寸回传撑开 iframe、落盘与刷新重开；另起本地 https / http 站点断言嵌 https 网页能加载且嵌入页读不到宿主、http 被 CSP 拦下（零外部网络依赖）。
- **图表子系统**：`<viz-chart>` 是 MiniMax GenUI 图表子系统的完整移植（model / colors / format / stats / chartjs / dom / plugins / element 共 9 个模块），21 种图型、逐系列配色、参考线与标注、数值标签、误差区间、箱线叠层、主题刷新都按原实现保留；Chart.js 由宿主**内联注入**沙箱（离线可画，不走 CDN）。卡片片段的写法契约（配置形状 + 图型清单）写在场景提示词与 `assets/nx-sk/references/B17-可视化卡片.md`。

### 0.48.x source 始终展开 + Peek 提交/编辑任务（2026-12-26，任务 #178）

- **source 第一层始终展开**：卡片模式不再把空 source 折叠成一行等点「写入」，始终渲染命令输入框（`SourceComposer`）。
- **Peek 左栏可提交任务**：写作区新增「文字 / 任务」切换；任务模式回车提交一条待领取命令任务（补 `nx-sk ` 前缀、记 `ackAt`、立即落盘并选中）。
- **可修改当前任务**：命令面板新增「编辑任务」内联编辑（保存即落盘）；人工标记按钮从纯图标改为一排带文字标签的按钮（已执行 / 执行失败 / 待领取 / 草稿 / 删除）；新增 CLI `task update`（`PATCH /api/entries/:ref/source-commands/:item`），改已执行 / 失败 / 软删任务会回到待领取并清空旧结果；任务历史记录「修改任务」事件。
- 拆分：`source/index.tsx` 的写作区拆到 `PastePane.tsx`、任务编辑纯函数到 `taskEdit.ts`（行长回到 800 以下，移除原行数登记）。

### 0.48.x 内置长数据区 field_data_long + html-hub 紧凑字段值（2026-12-26，任务 #180）

- **新增 schema v17 `field_data_long`**（内置长键值对区，`long-data:<id>` 定位；一条记录 = value + ext + 归属 field_data_id，不做版本管理；按 owner 支持 limit/offset 分页与批量取）。
- **新增 `long-data` 模块**：CLI / HTTP 同源 `get/list/put/rm`（列表默认只出 ext / bytes；`--meta-only`）。
- **html-hub 存储拆分**（任务 #181 反馈调整为卡片粒度）：字段 JSON 只留卡片 / 风格元数据 + 每个演示（= 画廊里一张入口卡片）的 `data: "long-data:<id>"`（**一张入口卡片一条 long-data**，value = 该演示下全部风格的 `{ name, slots, history }`）、`sig` 内容指纹；`historyCount` 留在风格元数据上。`writeStore` 统一 compact（有内联内容的风格以本次为准，否则沿用已存内容；删风格只改 payload、删演示删那一行）；存量数据由 v17 迁移搬入。`entry get/list` 不回填长内容；`html-hub get/list` 按链接 hydrate / 只读 ext；`html-hub get --demo --all-styles` 一次读整张卡片。
- **字段历史**：hub 字段的 `field_history.value` 存完整水合快照；恢复时拆回 lite + 长行（历史版本仍可还原源码）。
- **丢链接自愈 + v18 修复迁移（任务 #182）**：`compactHtmlHubValue` 遇到没有（或失效的）`data` 链接的演示时，先按 `ext.name` 认领归属字段值行下同名的卡片级 long-data（复用其 id 与内容，不把它当孤儿清掉），认领不到才新开行。schema v18（无 DDL）对所有 html-hub 字段值重跑 compaction，修复被旧进程 / 旧前端按 v17 前形状回写而断链的存量（补回 `data` / `sig` / `historyCount`，内容不丢）。`writeStore` 写前校验 `schema_version > CURRENT_SCHEMA_VERSION` 时抛 `StoreTooNewError`（旧进程不能回写更新版本的库）。深链 `#/entries?entry=<id>&peek=<字段 key>` 直达画廊、点卡片按需加载内容仍可用（`tests/web-hub-repair.mjs` 回归）。
- **面板 Peek 按需加载**：画廊只读卡片元数据（卡片显示「点击打开查看预览」）；点开某张卡片才按需取整张卡片（该演示下全部风格的 slots + 历史快照）并合并本地视图，同卡片内切风格不再请求；保存仍走同一条字段链。

### 0.48.x html-hub 文件链接模式（2026-12-26，任务 #177）

- **两种源码模式并存**：内联模式维持原样（html/css/js 进 JSON `slots`）；新增文件链接模式——风格值可带 `link: {html, css?, js?}`（相对 `~/nx-sk/html-hub/`，与附件中心 `~/nx-sk/files/` 并列），一个演示 = 一个 `.html` 文件或一个目录组（`index.html` + css/js）。`slots` 在链接模式下留空，`get` 按链接读盘，`put` / `history restore` 写回本地文件，`--file` 与 `--code-*` 互斥。
- **新增命令与路由**：`html-hub add --file <html 或目录>` / `html-hub link` / `html-hub unlink` / `html-hub file`（预览原样流，路由通配 `:path*` 支持嵌套相对路径）；`list`/`get` 简报带 `mode` / `link`，`get` 带 `fileRoot` / `missing`。
- **面板**：文件链接风格画廊卡片与工作台预览改用原样流 URL（相对 css/js/图片可加载；仍 `sandbox="allow-scripts"` 隔离），编辑区只读并显示链接提示条；`scenario` 与 `B19-HTML原型库` 明确两种模式与文件位置。

### 0.49.x 字段自描述 + 演示库字段（2026-12-25，任务 #169）

- **字段抽象父类接口**：`FieldBehavior` 新增必填 `describe`（`short` 短描述 / `long` 长描述 / `subcommands` 专属子命令）；每个字段实现类在 `core/fields/<type>/index.ts` 用 `fieldDescribe()` 提供，启动自检校验非空 + 长度门槛（`DESCRIBE_MIN`：short ≥ 40 字、long ≥ 300 字且含 `##` 小节），漏写或写太薄都会被拦住，漏写编译期即红。长描述由 `scripts/gen-field-describe.mjs` 从随包手册 B 序列与 `scripts/field-long-descriptions.mjs`（8 种标量字段的完整手册）生成到 `shared/fieldDescriptions.generated.ts`。
- **`describe` 命令**：新增模块 `fields` → `nx-sk field list`（全部定位短描述 + 架构总览）与 `nx-sk field describe [类型]`（短描述 + 长描述 + 子命令 + 三层落点），CLI 与 HTTP 同源。A 序列新增 `A04-字段使用SOP`。
- **内容厚度（任务 #170 反馈）**：短描述一律是一段话定位（放什么 / 值形状 / 与相邻字段边界），不是一两个词的标签；8 种标量字段（text / textarea / number / date / month / bool / select / tags）补上与 B 篇同构的完整手册（值形状 / 什么时候用 / 写入 / 读取 / 面板 / 常见错）。`field describe` 长描述段标题改为「完整字段手册」。
- **新字段 `svg-hub` / `html-hub`**：把 nx-ft 的 SVG / HTML demo 案例管理迁进字段值（多演示 × 多套风格 × 最近 5 条编辑历史）；CLI 模块 `svg-hub` / `html-hub` 共 12 条同构命令（list/get/add/put/rm/update/style/history）；面板在 Peek 子页复刻 nx-ft 布局（画廊：搜索/标签/卡片网格；工作台：左三槽位编辑 + 右实时预览 + 风格切换 + 历史回滚 + Ctrl+S 保存）。
- 文档同步：`B18-SVG演示库`、`B19-HTML原型库`、`A04-字段使用SOP`、SKILL.md、README、`docs/field-notion-ux.md` §23–24、`docs/field-architecture.md`、本文件、CHANGELOG。
