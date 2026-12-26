# 面板外壳：左目录 / 中正文 / 右大纲（IDE 形态）

> 状态：v1（2026-12-12，任务 #94）。
> 一句话：**面板要像 IDE，不像表单页**——左边是目录，中间是当前条目，右边是当前条目的结构。

## 一、为什么是这三栏

任务 #94 的原话是「完全没有做到那种 ide 的状态，希望它是和 obsidian 那种有左边栏中心视图，
然后还有右侧栏」。所以外壳按 Obsidian / IDE 的分工落地：

| 栏 | 回答什么问题 | 组件 | 什么时候在 |
| --- | --- | --- | --- |
| 左 · 目录 | 「库里有哪些条目、我现在在哪一支」 | `components/appSidebar` | 始终（可收起，`nx-sk-sidebar-collapsed`） |
| 左 · 列表 | 「这个父级下有哪些条目、哪些还没填」 | `pages/entries/EntryListColumn` | 只在侧栏收起时出现（#14：侧栏已能看到条目时不重复渲染） |
| 中 · 正文 | 「这一条写了什么」 | `pages/entries/EntryDetailColumn` → `blockBoard` | 始终 |
| 右 · 大纲 | 「这一条由哪些块组成、填到哪、还有哪些动作」 | `pages/entries/EntryOutlineRail` | 宽屏（≥ 1100px），可折叠 |

**左列表与侧栏树不是二选一的功能，是同一件事的两种密度**：侧栏树适合跳转，
列表带筛选与完整度适合清扫。侧栏收起时列表接管，展开时让位——不给同一个列表画两遍。

## 二、右栏（大纲）

三块，从上到下：

1. **属性**：完整度（`filled / total · ratio%` + 一条 3px 进度条）、呈现方式（卡片 / 文档，
   点击即切）、条目标签（chips + 编辑）。条目 id 不在面板里展示（#122）——需要定位走
   「更多 → 复制条目定位」。
2. **字段**：结构树的**前序遍历**——容器行加粗、子块缩进一档，与正文层级完全一致。
   文档模式下用**拍平后**的结构（与正文一致）：容器在 doc 里不渲染，列一个点了不动的分组行就是死控件。
   点一行 = `scrollIntoView` + 聚焦该块的第一个输入；空值字段弱化显示（`--soft-2`）。
   顶部有筛选：字段名搜索（保留命中项的祖先容器，否则子块会悬空）+「只看空」。
   内置资料袋（`source`）不参与「只看空」：它是暂存区，不计完整度。
   「空」用 `shared/values.ts` 的 `isBlank`（与服务端完整度同一判据）：debug 的 `{refs: []}`、
   空表 `{rows: []}` 都算空——面板自己写一份判据，就会出现「大纲说已填、完整度说缺」。
   目标在**已折叠的分组**里时，点这一行会先展开祖先再滚过去（正文没渲染它时点了不会有反应）。
3. **操作**：复制定位、变化历史——与页面工具栏右上角条目「更多」菜单**同一份动作清单**
   （`pages/entries/entryMenu.ts`），加动作不会只加在一边。

宽度（200–380px，默认 248）与折叠都落 `localStorage`，键前缀 `nx-sk-rail-*`。
它们**不进 `ui` 选择**：`ui` 只存「选了哪条条目 / 是否打码」这类跨会话有意义的选择，
栏宽是纯视觉偏好，与侧栏宽（`nx-sk-sidebar-w`）同一口径。

贴底对齐（#126）：右栏是 `sticky; top: 0`，相对的是 `main.body` 滚动区而不是窗口顶。
高度上限不用固定余量（`100vh - 140px` 会把底边悬在视口上方一大截），由 `EntryOutlineRail`
按滚动区实测写入 `--rail-max-h` = 滚动区可见高度 − 右栏当前上偏移 − `.cols` 底部内边距，
随 scroll / resize / ResizeObserver 更新：没滚时底边贴住视口底部内边距，吸顶时与正文列底边对齐。
条目完整（没有没填 / 已标不填）时底部 `.entry-hints` 不渲染；内置「原始资料」袋是暂存区
（`fill: optional`），不计入「已标不填」提示（#152）；末尾 `.blk-group-rail--tail`
虚线仍保留（「在末尾新建分组」的热区）。

窄屏（< 1100px）整条收起，**切换按钮同时隐藏**——只藏面板留着按钮就是一颗死控件。

## 三、「更多」菜单里的操作搜索

动作超过五六条之后，扫一列文字比打两个字慢。所以 `MoreMenu` 支持 `searchable`：
菜单顶部一条「搜索操作…」，按 `label` + `keywords`（英文别名）过滤。

三条约束：

- **只影响显示**：点击仍按原始 `items` 的 key 查表，不会因为筛选丢动作；
- **分隔线不留孤儿**：筛完只剩一段时不出现开头/结尾/连续的分隔线；
- **空结果给一句人话**（「没有匹配的操作」），不是一块空白浮层。

搜索框与菜单在同一个卡片里（`popupRender` 包一层 `.more-menu`），否则会飘成两层浮层。

## 四、代码位置

| 东西 | 位置 |
| --- | --- |
| 右栏本体 | `pages/entries/EntryOutlineRail.tsx` |
| 右栏动作清单 | `pages/entries/entryMenu.ts`（页面工具栏与右栏共用） |
| 左列表筛选条 | `pages/entries/EntryListColumn.tsx` |
| 操作搜索菜单 | `components/menu/index.tsx`（`searchable`） |
| 样式 | `styles/ide-shell.css`（`main.tsx` 里排在 `styles.css` / `doc-view.css` 之后） |
| 回归 | `tests/web-ide-shell.mjs`（大纲跳转 / 筛选 / 折叠持久化 / 菜单搜索 / 列表筛选） |

## 五、已知边界

- 右栏只读：它不提供「改字段值 / 拖块」，那些仍在正文（同一份数据不设第二个编辑入口）。
- 窄屏不提供抽屉式右栏：1100px 以下直接不显示，需要时用正文的块头菜单。
- 大纲按结构树顺序，不提供「按类型分组 / 按完整度排序」——那会变成第二个导航树。

## 六、左栏（目录树）的交互质感（#175）

对照视频《同样是侧边栏，为什么差这么多？》把左栏六类交互补齐，状态口径不变（三态仍落
`nx-sk-sidebar-state`，宽度仍落 `nx-sk-sidebar-w`）：

| 交互 | 落点 |
| --- | --- |
| ① 滑动式选中指示器 | `components/appSidebar/SbIndicator.tsx` + `.sb-ind`：树选中行与底部工具页共用药丸，切选中时 CSS 过渡滑过去 |
| ② 平滑折叠 | `useSidebarMotion.ts` 的 `sb-anim`（220ms 宽度过渡 + 内容淡出淡入）；`prefers-reduced-motion` 直切 |
| ③ 手风琴式子菜单 | antd collapse motion 让高度自然让位；`.ant-tree-treenode-motion` 子行阶梯淡入（styles.css #175 段） |
| ④ 浮出式菜单 | 收起态悬停 / 点击轨道「目录」→ `railPeek` 临时浮层（同一个 `aside` 切 `.sb-float`，不落盘） |
| ⑤ 拖拽调宽 | `sbWidthDrag.ts` + `useSidebarShell.ts`（既有三段手感，未改阈值） |
| ⑥ 拖拽排序让位 | `sbDragDrop.ts`（落点三区纯函数）+ 落点以下 `translateY(源行高)` 让位 |

两条实现口径，改拖拽 / 指示器前先看一眼：

- **拖拽用拖起时的布局几何做命中基准**（不是实时 rect）：让位只改 `transform`，基准不动，
  指针才不会在让开的缝隙里来回跳。节点引用也从不在拖拽中缓存——rc-tree 状态更新会重渲
  DOM、重写 `className`，这里每次按 id 现查，并直接用「DOM 上有没有这个类」判定是否要补画。
- **rc-tree 的 dragenter / dragover / drop 在捕获阶段截住**：它的 `dropToGap` 视觉与状态更新
  会和本组件的三区判定与让位打架（重渲还会抹掉 DOM 上的让位类）；落点语义仍与回归测试一致。

回归：`tests/web-sidebar-motion.mjs`、`tests/unit/sb-drag-drop.test.mjs`、`tests/unit/sb-tree-data.test.mjs`。

### #176 去掉选中竖条 + 收起全部条目

- `.sb-ind` 只保留整行底色药丸，不再画 `::before` 左侧 accent 竖条。
- 树顶工具行「新建条目」右侧新增图标钮 `[data-testid="sb-collapse-all"]`（`SbCollapseAllIcon`，竖排两枚相对
  chevron 的 `>><<`）：点击把全部目录折叠到只剩根行；没有展开目录 / 搜索过滤时置灰。
- 展开态落盘：`loadExpandedKeys()` 没落过盘返回 `null`（首次默认全展开），落盘 `[]` 原样记住
  （收起全部后刷新仍全收起，数据刷新不再重新撑开）。

回归：`tests/web-sidebar-collapse.mjs`。
