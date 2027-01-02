# 条目的文档模式（doc）

> 状态：v3（2027-01-02，任务 #216；同日任务 #217 收口默认自动保存 / 对齐 / 乐观加块性能）。替代 v1（#86，扁平字段）与 v2（Notion 排版外壳）。
> 一句话：**一个条目 = 一篇 Notion 式文档**；一个句子就是一个块，块内没有换行符；
> 重字段（md / 代码块 / textarea）是一个按钮，点开 Peek 编辑；切到卡片（块视图）时
> 连续的文档块自动收拢成**只读 md 块**，遇特殊字段切开。

## 一、数据模型（字段仍是唯一真相）

- 两种模式**共用同一份数据**：`entry_fields` 结构树（`kind / parent / sort` + 字段 `spec`）
  + `field_data` 值。切模式不改结构、不迁移数据。
- **文档块 = 带 `docStyle` 的字段行**（不另造存储）：
  - `text` 字段承载文字类样式：`p / h1 / h2 / h3 / ul / ol / todo / toggle / quote / callout / divider / code / link`；
  - `file` 字段承载媒体类样式：`image / attachment`（值仍是附件 id 数组）；
  - `docChecked`（boolean）：待办块是否勾选（`docStyle: 'todo'`）。
  - 样式与勾选态住在行的 `spec` 里，经 `entryFields` 原样下发到前端 `FieldDef`，
    CLI / HTTP 用 `entry block-add --doc-style <样式> [--doc-checked]`、
    `entry block-set --doc-style <样式> / --doc-checked=false` 读写。
- **不新增字段类型**：样式是同一份值的排版；加类型要三套目录 + 启动自检 + 长手册，
  而 docStyle 天然获得既有 CLI / 历史 / 搜索 / 加密能力。
- `entries.view_mode` 仍是 `card` / `doc` / `canvas`；新建条目默认读设置 `defaultViewMode`。
- **`table` 字段仍是多维表格**（`docs/table-multidim-acceptance.md`），不当 md 表格、
  不参与文档块合并——在文档视图里是它自己的字段块，在卡片视图里仍可编辑。
- 没有 `docStyle` 的普通字段（历史 text/file、number/date/select/tags/secret/quick/table/md…）
  是「两边通用字段」：两种视图都能编辑，不参与合并。

## 二、块样式（`src/shared/docBlocks.ts`）

| docStyle | 字段类型 | 文档视图呈现 | 合并到卡片 md 时 |
| --- | --- | --- | --- |
| `p` 段落 | text | 单行自增高输入，占位 `输入文本，按 '/' 调用指令…` | 原文（块间空行） |
| `h1` / `h2` / `h3` | text | 阅读级标题字号 | `# ` / `## ` / `### ` |
| `ul` 无序列表 | text | 左侧圆点 + 单行输入 | `- item`（相邻项单换行） |
| `ol` 有序列表 | text | 左侧 `1.` 序号（连续 ol 块递增，空项不占号） | `1. item` 连续编号 |
| `todo` 待办 | text | 复选框 + 单行输入（勾选 = `docChecked`） | `- [ ] item` / `- [x] item` |
| `toggle` 折叠列表 | text | 三角标记 + 单行输入 | 原文 |
| `quote` 引用 | text | 左侧竖线 + 斜体 | `> item` |
| `callout` 提示 | text | 软底 + `!` 标记 | `> item` |
| `divider` 分割线 | text | `<hr>`（选中后 Backspace/Delete 删除） | `---` |
| `code` 代码块 | text | **按钮**（报行数）→ Peek 等宽多行编辑 | 围栏代码块（内容含 ``` 自动加长围栏） |
| `link` 链接 | text | 单行输入 + 匹配 http(s) 时出现「打开」 | `[文本](url)` |
| `image` 图片 | file | 内联图片（点击放大、可拖入/选择上传/移除） | `![文件名](f_id)` |
| `attachment` 附件 | file | 附件胶囊（点开、可拖入/选择上传/移除） | `[文件名](f_id)` |

> 列表 / 待办还有 `docIndent`（0~3）：文档里按层级缩进显示；合并成 md 时按**父项内容列**缩进——
> 子列表要落到父项内容列才算 CommonMark 的真嵌套。内容列 = 父项缩进 + 父项 marker 宽度，而 marker
> 宽度只能按实际那一行算：`ul` / `todo` 是 `- `（2 列，待办的 `[ ] ` 是 GFM 正文不是 marker），
> `ol` 是 `N. `（第 10 项起 4 列）。写死 2 会让有序列表变平表，写死 6 会让待办变字面 `- [ ]`。

## 三、文档视图交互（`components/docBoard/`）

| 动作 | 行为 |
| --- | --- |
| Enter / Shift+Enter | 在光标处把当前块拆成两块（左半句留当前块、右半句新建块）；**不产生块内换行** |
| Markdown 输入语法 | 段落块里敲 `# ` / `## ` / `### ` / `- ` / `* ` / `1. ` / `[] ` / `> ` / `! ` / `---` / 三反引号
  就地变成标题 / 无序 / 有序 / 待办 / 引用 / 提示 / 分割线 / 代码块（只认行首、只作用于段落，正文中间的 `a- ` 不误触发） |
| 空列表 / 空标题 / 空引用里 Enter | 退出成普通段落（不无限续空块） |
| 块首 Backspace | 非空 → 并进上一文字块；空列表/标题 → 回退段落；空段落 → 删块（只剩一块时不删）；分割线选中后 Backspace / Delete 也删块 |
| 删除块 | 删除 = **归档**（行与值都留着）：给一条带「撤回」的提示，点撤回把块连同样式、值、原位置一起找回；并块（合并两段文字）不给撤回，用「放弃改动」回退 |
| ↑ / ↓ | 在块首 / 块尾跨到上 / 下一个文字块 |
| Alt+↑ / Alt+↓ | 整块上移 / 下移（与卡片视图同一组键位；只与同级兄弟换序，不改归属） |
| 粘贴 / 拖入图片 | 文字块里 `Ctrl+V` 或拖入图片 → 自动上传附件库并在本块下方插入图片块 |
| Tab / Shift+Tab | 列表 / 待办缩进一级 / 退一级（0~3 级；段落与标题上不拦 Tab，保留焦点导航）；缩进存 `spec.docIndent`，合并成 md 时按父级 marker 宽度输出嵌套列表（有序列表每级独立编号；断点语义见 §六） |
| 多行粘贴 | 一行拆成一个块（后续行逐个新建，留在原容器里）；行首缩进（2 空格一级，0~3）折成 `docIndent`，粘嵌套列表保留层级；按行首 markdown 前缀识别样式：`# ` 标题、`- ` 无序、`1. ` 有序、`- [x] ` 待办、`> ` 引用、`---` 分割线、围栏代码保留多行；空块粘贴第一行带前缀时当前块也切成对应样式 |
| 空块 `/` | 打开块类型菜单：分组（基础块 / 媒体与链接 / 字段）+ 右侧快捷键提示 + 过滤 + ↑↓/Enter/Esc |
| hover 沟槽 | `+` 在下方加块、拖柄换序、「转换」（Turn into：文字/媒体块任何内容都可换样式，只换样式保留内容；换字段类型仅空块）、块菜单 `⋯`（查看 / 定位复制 / 业务场景 / 历史 / 编辑字段属性 / 移除） |
| 拖拽 | 复用 `dnd/engine`：上/下缘插入，蓝线落点反馈 |
| 底部「+ 添加块」 | 在文档末尾加一个段落块，焦点自动落进去；`+` 与块沟槽的 `+` 同列、「添加块」文字与正文列对齐（任务 #217） |
| 空文档 | 「开始写…（点击这里，或按 / 选择块）」 |

- 拆块 / 并块是「文字改动 + 结构改动」：`block-add`、`block-remove` 请求携带 `set` 把当前块的
  新值随本次结构操作一起落盘（不点保存就刷新也不会丢字 / 重复）；其余输入仍进草稿，按既有保存链落盘。
- **严禁块内出现换行符**：展示与写入都把意外混入的 `\n` 折成空格；多行内容只存在于
  Peek（md / textarea / 代码块）与卡片视图的 md 字段里。
- 建块的聚焦只由文档编辑器自己的 `pendingFocus` 负责（`onAddAfter` 传 `focus: false`）：
  页面层的 `ui.focus` 会 160ms 后再聚焦一次、且不设 caret，两份机制会抢光标。
- **打字输入缓冲（性能）**：正在输入的这一段停在块内本地 state，**停手 300ms** 才落进草稿
  （一次渲染代替几十次）；失焦 / 拆块 / 并块 / 缩进 / 移动 / 斜杠 / Ctrl+S 之前一律先 flush 缓冲，
  缓冲不跨语义操作（任务 #217 起去掉了「首字符立即落草稿」：文档模式默认自动保存、不再有「未保存」条
  的插入位移，而且首字落草稿会让自动保存定时器在连续打字途中把半句存进服务端）。
  120 块连打 30 字 p50 8.9ms → 0.9ms（详见 `process.txt` 第 10 轮）。
- IME：合成期间（`isComposing` / `keyCode 229`）不触发拆块与菜单导航。

### 默认自动保存（任务 #217）

- **文档模式默认直接保存**：文档视图恒走自动保存（不看设置项 `autoSaveFields`——设置只管卡片/画布）。
  改完停手 800ms 自动 PATCH 落盘（块内缓冲先停手 300ms 落草稿），**成功不弹提示**。
- **不常驻「未保存」条**：正常编辑 / 自动保存中都不显示 `N 处改动未保存`。只有自动保存失败或断网时
  才在卡片顶部显示一条失败提示：`未保存 · 失去连接`（断网 / 服务无响应）或
  `未保存 · 保存失败：<原因>`（服务端拒绝），带「重试 / 放弃改动」；恢复联网（`online` 事件）会自动重试，
  成功后提示条消失。手动模式（卡片/画布把 `autoSaveFields` 关掉）仍保留原来的脏值条。
- **导航不再弹「未保存」确认框**：自动保存开着时，跨条目跳转 / 侧栏换条目 / 工具页切换 / 新建 / 复制
  之前先静默落盘再走；落盘失败则留在原页并显示失败提示。手动模式仍弹原「保存并打开 / 取消」确认框。
- **块操作直接用响应**：`block-add / block-set / block-remove / block-move / block-convert` 的响应
  本来就带整条条目（服务端 `persist` 返回 `getEntry` 结果）——直接拿它更新 detail，不再 POST 完再
  GET 列表 + GET 条目（省两次往返与整页重读）。打码态仍回退带 `mask=1` 的重读。
- **乐观加块（Enter 拆块 / `+` 添加块 / 多行粘贴）**：面板先用 `genFieldKey()` 预分配
  `f_<16 位十六进制>` key 随请求下发（`block-add --field-key`，服务端只认系统哈希形态且不撞车才沿用），
  新块立刻叠在确认条目上渲染（`optimisticBlocks.ts` 的 `mergePendingAdds`）并聚焦；
  Enter 后紧接着打的字直接落进新块，不等服务端往返。加块请求按调用顺序串行排队（后一个块能以
  还没回来的前一个块为 `before` 锚点）；响应回来以响应条目为准，失败则移除乐观块并保留原块文字。
  实测 120 块：Enter → 新块出现 + 聚焦 64ms → 8ms（4× CPU 节流 314ms → 47ms），
  Enter 后立刻连打不再丢字 / 串到旧块。
- **行级 memo**：`DocBlockRow` 走 `React.memo`（比较值 / 序号 / 缩进 / 稳定回调 / def、node 浅比较；
  文字块不吃 `ctx`），`DocBoard` 的行回调收成稳定引用，`fieldActions` 收进 `useFieldActions`——
  自动保存重读 / 打字不再把 100+ 行全部重画。

### 对齐（任务 #217）

- 一条左基线：标题、段落 / 列表文字、底部「添加块」文字都从正文列起；左边留出 86px 沟槽列
  （hover 时浮出 `+` / 拖柄 / 转换 / 菜单），窄屏收成 66px。
- 底部 `+ 添加块` 的 `+` 与块沟槽的 `+` 同点击区几何（left 4 起 20×22 居中），位置逐像素对齐；
  空文档占位「开始写…」同样从正文列起。
- 失败提示条（`.entry-dirty-bar`）的 sticky 顶位改为 `top: 0`（相对滚动容器 `main.body`），
  不再向下压到标题上（旧 48px 是给已撤销的旧条目头让位）。

## 四、重字段 = 按钮 + Peek（块视图 → 文档视图的优化模式）

- `md` 与 `textarea`：`caps.peek = true`，文档视图里收成一个按钮（标题 + 摘要 + 行数/字数），
  点开进入 Peek（side / center / fullpage），Peek 里是各自的完整编辑面
  （md 仍是 CodeMirror 实时编辑；textarea 仍是自适应高度多行）。
  深链 `#/entries?entry=<id>&peek=<字段 key>` 可直达，关闭清参。
- 有 Peek 页的字段（quick / grill / artifact / shortcut / source / a2ui / dbdesign / mindmap /
  html-hub / svg-hub / rive / blender / visualize）沿用各自的「按钮 + Peek」控件。
- **空态也收成一个按钮**（任务 #216 评审 P2-5）：artifact / html-hub / mindmap / svg-hub / rive /
  visualize / dbdesign / a2ui / blender 这些 section 型重字段空着时，文档正文里只留一个
  `.doc-peek-btn`（字段名 +「空 · 点开编辑」）；点它就**就地展开控件本体**（空态里的
  「载入示例 / 打开…」入口照旧可用）。不跳 `?peek=`：这些字段的 Peek 是控件自己的 open 状态，
  实测跳 hash 后什么也不会打开（面板探针验证）。判定在 `fields/doc.ts` 的 `docEmptyChipOf`，
  只对「section + 有 Peek + 不是 md/textarea + 不是 quick + 不是 table」生效。
- **`table` 是唯一的例外**：它是多维表格（要就地改单元格、加列、筛选），在文档视图里保留
  自己的表格控件，不退化成一个按钮；`table` 的 Peek 只用于「记录详情」，与文档模式无关。
- 代码块（docStyle=`code`）同理：主层按钮（报行数）→ Peek 里等宽多行编辑，深链同样生效。
- 其他普通字段在文档视图里走各自的 `components/fields/<type>/doc.ts`（日期/数字/选择/标签/勾选
  行内控件；表格/清单/文件保留自己的结构），两边都可编辑。

## 五、卡片（块视图）的只读合并块（文档视图 → 块视图的优化模式）

投影是**读侧计算、不落盘**（`shared/docBlocks.ts` 的 `projectCardNodes`）：

1. 同一父节点下连续的一串「带 `docStyle` 的字段」→ 合并成一个虚拟节点
   （key `__docmerge__:<首块 key>`，`props = { docMerge: true, markdown, sourceKeys }`）；
2. 遇到任何非文档块（quick / table / md / 普通字段 / 容器）就切开；
3. 合并 md 按第二节的映射生成；全空的 run 不产出合并块；容器内部递归同样处理；
4. 卡片视图把虚拟节点渲染成**只读 md 块**（`MdView`，图片按附件表解析成缩略图 + 放大镜）：
   标注「只读 · 由文档视图的 N 个块合并为 md」，带「去文档视图编辑」按钮切回文档视图；
   不可编辑、不可拖（`noDrag/noDrop`）。

例（owner 给的验收例子）：`文本行 a`、`文本行 b`、`quickask`、`文本行`、`图片`
→ 文档视图 5 个块 → 卡片视图 3 个块：`md(文本行 a + 文本行 b)`、`quickask 字段块`、
`md(文本行 + ![图片](f_id))`，前两段 md 只读，quickask 两边可编辑。

## 六、已知边界（v3）

- 单块文档（run 长度 1）在卡片视图里也合并为只读 md（与 owner 例子口径一致）——
  编辑回到文档视图，合并块上有出口。
- 没有跨块选区 / 多选删除 / 块复制 / 撤销栈（块结构操作直接落服务端；未做本地 undo 栈）。
- 折叠列表（toggle）目前是单行样式，**子块暂未支持**；列表缩进已支持（Tab / Shift+Tab，0~3 级）。
- 缩进只作用于列表 / 待办（与 Notion 一致）：段落、标题按 Tab 仍是焦点导航。
- 多行粘贴按行首前缀识别（标题 / 列表 / 待办 / 引用 / 分割线 / 围栏代码）；行内 markdown 标记
  （`**粗体**` 等）在文档块里按纯文本显示，合并到卡片 md 后才按 markdown 渲染。
- 被合并的只读 md 块不支持从卡片侧改单个源字段；历史 text 字段里已有的换行在文档视图里按
  空格展示（首次编辑后即单行）。
- 容器（group）只在卡片视图显示；文档视图把子块拍平进正文（与 v1 一致）。
- 代码块没有语言选择/高亮（等宽文本编辑；围栏不写语言）。
- **有序列表编号的断点语义**（文档视图与卡片 md 同一口径，由 `docBlocksToMarkdown` / `docOrderedNumbers`
  两个纯函数共享）：① 空文档块（`docBlockMd` 产物为空串）整块跳过——既不占号，也不打断列表；
  ② 分割线、非空代码块、有值图片这类「有 md 产物但不是列表」的块会打断列表（两侧都重新从 1 起）；
  ③ 缩进更深的子列表（ul / todo）只重置自己这一层，父级 ol 继续连续编号；
  ④ 任何非文档字段（quick / table / md …，不论空不空）都是 hard break——卡片投影在这里切开 run。
  改这块时注意：**「空」与「打断」的口径必须由同一个纯函数给**，两边各判一次一定会漂。
- 乱序撤回已按锚点归位（`meta.detachedPrev / detachedNext`）：先删的块后撤、后删的块先撤都能
  回到原位；只有两个锚点兄弟后来都被删掉时才退回按 sort 退半格（此时位置取「原格附近」）。
- 打字后 ≤300ms 内直接刷新 / 关页：块内缓冲里那一小段还没进草稿（任务 #217 起不再有「N 处改动未保存」
  条在提示——文档模式默认自动保存；Ctrl+S、失焦、拆块/并块/缩进/移动前都会先落盘）。
- 自动保存失败提示条只在失败 / 断网时出现；断网期间再编辑不会反复重试打点，恢复联网或下次编辑 / 点「重试」
  时续存。卡片 / 画布的 `autoSaveFields` 默认仍是关（手动保存 + 脏值条），不影响文档模式。
- 多行粘贴是**逐行发 `block-add`**：100 行实测约 2.4s（99 次请求、不丢行）；再长建议先粘进 md 字段。
- 粘贴缩进的单位是**这段文本里最小的正缩进**：手写 md 的 2 空格、从渲染后网页复制的 4 空格、Tab
  都只算一级（旧版写死 2 会让 4 空格一次跳两级）；首块缩进随样式一起落 `spec.docIndent`，
  深于 3 级收口到 3。全部行都不缩进时退回 2（没有可比对象）。
- 字段 manifest 只剩 `Component / kind / role` 三项：`doc.enter / doc.convertExcluded` 已随文档编辑器接管
  删除（它们从 BlockBoard 时代遗留，删除 `DOC_ENTER_TYPES` 后就无人读了）。

## 七、页面链接：@ 提及 / [[双链]] / 空格提问（任务 #218）

三种入口都落在「文档块」这一层，不新增字段类型：

| 入口 | 行为 | 落盘形态 |
| --- | --- | --- |
| 文字块里输入 `@` | 贴着输入框弹出页面搜索结果（`GET /api/resources/search?scope=reference&kind=entry`，与 reference 字段的检索面板同一后端）；↑↓/Enter/Tab/Esc 可选，`@关键字` 从文字里移除 | 在该块下方新建**页面链接块**：`docStyle='ref'` 的 `reference` 字段，值 `{ v: 1, refs: ['nx-sk://entry/<id>'] }` |
| 文字块里输入 `[[标题]]` | 标题就是写作提示词（参考 nx-kn 的占位思想）；输入即按标题查库，没有就新建一个**临时子条目**（`parent` = 当前条目） | 文字原样留在块里；块下方出现 `[[标题]]` chip（可点开子条目）。DSH 面板里 chip 右侧多一颗按钮，把「创建 / 补全」任务交给 DSH |
| 空文字块行首敲**一次空格** | 在该块下方弹出会话输入框（Notion AI 式）；回车把问题写成 source 的任务，带「文档第 N 行附近（共 M 行）」与附近几块的内容 | `source` 袋里一条 `pending` 任务，正文见 `shared/docLinks.ts` 的 `buildDocAskTask`；DSH 面板里同时把 source 业务场景 + 这条问题发给 DSH |

- **文档视图里内置「原始资料」（source）不再显示成块**：它改由「空格提问」驱动，正文中间不再摆资料条
  （大纲也一起藏掉；卡片视图不变，仍是有输入窗口的资料工作台）。提问写进 source 后照常走 `task list` 领取。
- **页面链接块（`ref`）**：值形状与 `reference` 字段完全一致（`{ v, refs }`），所以 `resource resolve` /
  `resolve-batch` / 引用检索都能直接复用；chip 主文本是**被引用条目的实时标题**，点击经导航守卫打开
  （跨条目会先落盘草稿）；失效链标灰并退回复制定位符；`×` 从 refs 里删掉这一条。
- **`[[标题]]` 的临时子条目**：同名条目已存在就复用（`entry add` 全库重名会拒绝，这里按标题回查）；
  新建后 chip 才可点。子条目只是「空壳 + 标题」，内容由人或 DSH 补。
- **DSH 提示词的两层结构**（`shared/docLinks.ts` 的 `wrapSystemContext`）：标准上下文（条目 / 位置 / 可用
  命令 / 纪律）包在 `<nx-sk>…</nx-sk>` 里，**用户要求写在块外**（`用户要求（优先于系统上下文）`），
  agent 一眼能分出层级。source 字段的业务场景复制 / 交给 DSH 同样包在 `<nx-sk>` 里。
- 服务端硬约束：`ref` 样式只能挂在 `reference` 字段上（`block-add` / `block-set` 都校验），
  text 字段挂 `ref` 会被拒；`docStyleFieldType('ref') = 'reference'`。

## 八、代码位置

- 共享词汇与投影：`src/shared/docBlocks.ts`；单测 `tests/unit/doc-blocks.test.mjs`。
- 文档块编辑器：`src/web/frontend/components/docBoard/`
  （`index.tsx` / `DocBlockRow.tsx` / `DocTextBlock.tsx` / `DocMediaBlock.tsx` /
  `DocCodeBlock.tsx` / `DocTypeMenu.tsx` / `menu.ts` / `MergedDocBlock.tsx` / `focus.ts`）。
- 保存链与乐观加块（任务 #217）：`pages/entries/useEntrySave.ts`（自动保存 / 失败态 / 静默重试）、
  `pages/entries/optimisticBlocks.ts`（待确认块叠加投影）、`pages/entries/useEntryBlockOps.ts`
  （响应直用 + 乐观加块队列）、`pages/entries/useFieldActions.ts`（稳定字段动作表）。
- 卡片投影接入：`pages/entries/EntryDetailColumn.tsx` + `components/blockBoard/index.tsx`（`docMerge` 分支）。
- 重字段 Peek：`components/fields/md/index.tsx`、`components/fields/textarea/index.tsx`。
- 字段角色/UI manifest：`components/fields/{manifest.ts,doc.ts}` 的 `doc.role`。
- 服务端：`src/modules/entries/blocks.ts`（`--doc-style` / `--doc-checked`）+
  `actions/entry-block-add.ts` / `entry-block-set.ts`。
- 页面链接（任务 #218）：共享词法与提示词 `src/shared/docLinks.ts`；面板 `components/docBoard/` 的
  `DocMentionMenu.tsx`（@ 搜索）/ `DocRefBlock.tsx`（页面链接块）/ `DocWikilinkRow.tsx`（[[双链]] chip）/
  `DocAskBox.tsx`（空格提问）/ `useDocLinks.ts`（三条链路的网络与导航）；
  回归 `tests/unit/doc-links.test.mjs` + `tests/web-doc-links.mjs`。
- 样式：`src/web/frontend/styles/doc-view.css`（「文档视图 v3」段 + 「任务 #218」段）。
- 回归：`tests/web-doc.mjs`（owner 合并例子 + 编辑手感全链路）、`tests/web-doc-autosave.mjs`
  （任务 #217：默认自动保存不常驻「未保存」、失败/断网提示、对齐几何、乐观加块不丢字）、
  `tests/unit/optimistic-blocks.test.mjs`（待确认块顺序 / 值 / set）、`tests/web-doc-group.mjs`
  （doc 不渲染容器 / 嵌套 ol 与 todo / 容器内粘贴 / 空态重字段按钮）、`tests/web-doc-undo.mjs`
  （容器内乱序撤回）、`tests/web-doc-numbering.mjs`（文档视图编号 vs 卡片渲染编号必须一致）、
  `tests/web-doc-table.mjs`（table 是多维表格：就地编辑、不并入只读 md）、`tests/web-md-live.mjs` /
  `tests/web-md-table.mjs`（文档里 md 按钮 → Peek 编辑面）、`tests/unit/peek-route.test.mjs`（16 类 Peek）、
  `tests/unit/doc-blocks.test.mjs`（投影 / 转义 / 缩进 / 编号口径）、`tests/unit/structure-tree.test.mjs`
  （块增删改移 + 锚点撤回）。
- 过程记录：仓库根 `process.txt`；验证脚本与截图：`.tool/present/216/`。
