# 条目的文档模式（doc）

> 状态：v1（2026-12-06，任务 #86，schema v14）。
> 一句话：**一个条目 = 一篇文档**。卡片模式把字段渲染成「带标题的块」，文档模式
> 只保留内容本身——不显示字段名 / key / 填写提示，块之间没有常驻边框。

## 一、数据模型

- `entries.view_mode`（v14）：`card`（默认）或 `doc`。
- 两种模式**共用同一份数据**：`entry_fields` 结构树（`kind / parent / sort`）+
  `field_data` 值。切换模式不改结构、不改值、不迁移数据。
- 新建条目读设置 `defaultViewMode`（默认 card）直接建草稿；页面工具栏右上角条目「更多」里可随时切换（PATCH `view-mode`）。
- **结构容器（group）只在 card 视图显示**；doc 是线性阅读，渲染时把容器子块提到正文，不出现分组标题/面板。容器信息仍留在 structure（ext/结构行）里，切回 card 立即恢复。
- 每种字段的真实场景与 Notion 对照见 [`field-notion-ux.md`](./field-notion-ux.md)。

## 二、渲染规则（doc）

| 元素 | 卡片模式 | 文档模式 |
| --- | --- | --- |
| 字段块 | `.blk` + `.blk-head`（字段名 / key / 提示 / 菜单） | 同一份结构树；标题区退到左侧 hover 沟槽 |
| 容器 | 带标题的 `.panel`，可折叠 | 不画标题、不画边框；子块直接铺开 |
| 字段控件 | 保留控件自己的外观 | 文本类控件去边框；checkbox / 日期 / 文件 / 表格保留各自识别形态 |
| 原文 | 无工具条（仅服务端告警时 `.board-bar` 一条提示） | 不渲染工具条；底部只有一行极弱的「+ 添加块」 |
| 条目头 | 标题 + 说明 + 完整度 / tags | 标题放大、说明去框、完整度 / tags / id 退场 |

页面阅读栏为 780px 居中；标题与正文共用同一条栏。

## 三、交互

| 动作 | 行为 |
| --- | --- |
| Enter | 光标在块末尾 → 在下方续一个文本块；光标在块中间 → 交还控件（textarea 换行） |
| Shift+Enter | 软换行（不产生新块） |
| `/` | 空块内打开类型菜单；选一个类型 = **就地转换当前空块**（不新增块） |
| 左侧 `+` | 在块下方插入一个新块（类型菜单） |
| 左侧 `⇄` | 仅空块出现；把当前块转成另一个字段类型 |
| 左侧 `⋮⋮` | 块菜单（查看 / 历史 / 编辑字段属性 / 移除） |
| 底部「添加块」 | 在文档末尾续一个文本块 |
| Backspace | 空块开头按 Backspace = 删除该块（有内容时交还控件） |
| 容器 | doc 模式显示可双击改名的小节标题；标题不会作为字段名常驻 |
| 原始资料 | 空 source 只在 hover / focus 时出现，避免首屏出现表单条 |
| 拖拽 | 复用卡片模式的引擎：上/下缘换序、左右缘并排、拖进容器；doc 模式有插入线反馈 |
| 键盘 | Alt+↑↓ 换序、Tab 缩进、Shift+Tab 提升（与卡片模式一致） |

### 类型转换约束（安全）

- **只允许空块转换**。服务端 `entry block-set --type` 会检查该字段当前值；非空直接拒绝，
  避免「text → secret 后明文仍以明文落盘却被 UI 当密文」这类错配。
- 转换只改 `entry_fields.type` 与 `spec.type`，不动 key、位置、历史。
- 容器不能转换成字段；内置 `source` 字段不能转类型。

## 四、字段类型的 doc 适配

| 字段类型 | doc 下的呈现 |
| --- | --- |
| `text` | 自动增高 textarea（单行字段也当段落）；Enter 续块、Shift+Enter 软换行 |
| `textarea` / `md` | 正文直接铺开；md 为单面实时编辑（边写边排版、当前行露源码，表格在表外渲染成真 `<table>`），工具条/图片库隐藏，图片最大 380px |
| `number` / `date` / `month` / `bool` / `select` / `tags` | 原生控件去边框，字号/行高继承正文 |
| `secret` | 去边框输入框；hover 块头仍保留「密文」标记 |
| `file` | 引用行去边框、去掉灰底；上传/附件中心入口保留 |
| `table` / `entrylist` | 外层卡片去边框；表格内部的行列线保留（数据要可读） |
| `shortcut` | 折叠条去边框；详细面板仍走 peek |
| `source` | 空袋子默认隐藏，hover/focus 才出现；有内容时仍可打开抽屉；点箭头就地展开只读清单 |
| `grill` / `debug` | 保留各自面板（peek 语义不变） |
| 容器行 | 显示为可双击改名的小节标题；不画边框 |

## 五、已知边界（v1）

- Enter 只做「末尾续块」，**没有**做 Notion 的光标处拆分；光标在中间时保留控件自己的行为。
- 斜杠菜单支持输入过滤与 Enter 选第一个；不支持上下键导航。
- 拖拽手柄固定在块左侧沟槽，窄屏（<720px）可能贴近侧栏；需要再补响应式规则。
- 复杂控件（表格 / 清单 / 文件）仍带自己的内部边框；文档模式只去掉「块与块之间」的边框。
- 空块 Backspace 删除已支持；**合并内容、块复制、多选拖拽未做**。
- 单行 text 在 doc 下渲染成自动增高 textarea（Shift+Enter 软换行）；md 同理。
- 「空块」的判定是值本身为空；富文本里只有空白字符目前仍算有值。

## 六、代码位置

- 模式开关：`pages/entries/index.tsx` 页面工具栏的条目「更多」菜单（`pages/entries/entryMenu.ts`）+ `entries.view_mode`。
- 文档渲染：`components/blockBoard/index.tsx`（`variant="doc"`）+ `components/blockShell/BlockShell.tsx`（`doc`）。
- 字段 doc 适配：`components/fields/<type>/doc.ts`（18 个类型各自一个组件）+
  `components/fields/doc.ts`（`Record<FieldType, Control>` 分发 + text 回退）。
  依赖单向：`fields/<type>/doc.ts → fields/index.ts → 控件目录`；新增类型漏适配由
  `tsc` 与 `tests/unit/doc-adapters.test.mjs` 同时报红。
- 样式：`src/web/frontend/styles.css` 的「v14 文档模式」段。
- 结构操作：`modules/entries/blocks.ts`（block-add / block-set / block-move / block-remove）。
- 回归：`tests/web-doc.mjs`（无字段名 / 无边框 / Enter 续块且值不丢 / 斜杠就地转换 / 切回卡片）。