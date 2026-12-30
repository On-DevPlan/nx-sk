# 任务 #77 第 5 轮 · 顶栏工具栏（`span.crumbs-slot`）原型设计

> 轮次：#77（第 5 轮，派生自 #71 → #73 → #75 → #76）
> 主人原话：
> 「首先是刷新键也需要移到slot中，然后对于。这里的整个工具栏的设计不太满意，需要优化一下，当前感觉看着很奇怪，**你先不修改，先设计几版原型html**」
>
> **本轮口径：只出原型，不改生产代码。** 本目录下 4 个 `.html` 是自包含的设计原型（CSS 全内联，不引构建产物），
> 可直接双击在浏览器打开。仓库里所有 `.ts/.tsx/.css` 生产文件**零改动**。

---

## 一、定位结论（文件 : 行号）

### 1.1 `span.crumbs-slot` 在哪里

| 角色 | 位置 | 说明 |
|---|---|---|
| **DOM 落点** | `src/web/frontend/App.tsx:340` | `<span className="crumbs-slot" ref={slotRef} />` —— 一个**空**的 span，只是个插槽；没有任何内容直接写在里面 |
| **插槽 state** | `src/web/frontend/App.tsx:88` | `const [topbarSlot, setTopbarSlot] = useState<HTMLElement \| null>(null)` |
| **ref 回调** | `src/web/frontend/App.tsx:89-92` | `slotRef` —— 只在拿到元素时写 state（避免 StrictMode 双挂载多闪一帧） |
| **Context 提供者** | `src/web/frontend/App.tsx:331` | `<TopbarSlotContext.Provider value={topbarSlot}>` 包住整个 `.main` |
| **Context 定义** | `src/web/frontend/util/topbarSlot.ts:10` / `:14` | `TopbarSlotContext` / `useTopbarSlot()` |

### 1.2 谁往 slot 里塞 `.topbar-actions`

| 角色 | 位置 | 说明 |
|---|---|---|
| **填充者** | `src/web/frontend/pages/entries/EntryTopActions.tsx:41-78` | `useTopbarSlot()` 拿落点 → `createPortal(group, slot)`（**`:78`**） |
| **`.topbar-actions` 本体** | `src/web/frontend/pages/entries/EntryTopActions.tsx:43` | `<div className="topbar-actions">`，内含：完整度胶囊（`:47`）、大纲钮（`:48-57`）、打码钮（`:58-67`）、更多下拉（`:68-73`） |
| **被谁渲染** | `src/web/frontend/pages/entries/index.tsx:644` | 条目页渲染 `<EntryTopActions …>`；`:643` 处 `draft ? … : null` |
| **插槽未就绪时不渲染** | `EntryTopActions.tsx:77` | `if (!slot) return null;` —— 动作组只有落在顶栏那一行才对 |

也就是说：**DOM 位置归 App 顶栏，状态留在条目页**，中间靠 portal 搬运。顶栏本身不持有任何条目动作的状态。

### 1.3 「刷新键」当前在哪 / 为什么没在 slot 里

| 事实 | 位置 |
|---|---|
| 刷新键现在在 `.crumbs` 里，但**排在 `.crumbs-slot` 之后** | `src/web/frontend/App.tsx:341-343` |
| 它的 class 是 `btn small ghost`，**没有挂 `icon-btn`** | 同上 |
| #71（commit `1f6f218`）把条目动作组整组上移时，动作组落在「刷新数据」**左边**，刷新键本身**留在原位** | `App.tsx:338-340` 的注释就写着「放在『刷新数据』左边」 |
| #72（commit `8c4b23d`）把刷新键的「刷新数据」文字删掉只留图标，**但仍然没加 `icon-btn`** | 于是它从「图标+文字的宽钮」变成了一颗 **29×22 的横条**，而同一排其它三颗是 **22×22 的方钮** |

**结论**：刷新键从来没被"漏掉"，它是**从未被搬进 slot**——#71 只搬了条目动作组，#72 又把它瘦身成纯图标却没同步规格。于是主人的第一句「刷新键也需要移到 slot 中」正是补这个历史欠账。

### 1.4 相关样式（改动时会碰到的）

| 选择器 | 位置 | 要点 |
|---|---|---|
| `.crumbs` | `src/web/frontend/styles.css:371-385` | `gap:8px` / `padding:4px 12px` / `min-height:36px` / `overflow-x:auto`（窄屏自己横滚） |
| `.crumbs .ant-breadcrumb` 等 | `styles.css:386-391` | 字号 `var(--fs-core)`；crumb 文字 `--ink`，链接与当前项 `--mid` |
| `.crumbs-slot` | `styles.css:812` | `display:inline-flex; align-items:center; flex:none` |
| `.topbar-actions` | `styles.css:813` | `display:inline-flex; gap:6px` |
| `.topbar-act` | `styles.css:814` | 写的是 `width/height:26px`，**实际不生效**——被更高特异性的 `.btn.small.icon-btn`（`global.css:106`，宽 22px）与 `.btn.small`（`global.css:78`，高 22px）盖掉，真正渲染是 **22×22** |
| `.topbar-act.on` | `styles.css:815` | `background: var(--hover)`（实心块）+ `border-color: var(--line-strong)` + `color: var(--ink)` |
| `.cmp-pill` / `.cmp-pill:hover` / `.cmp-pill-caret` | `styles.css:818-821` | 完整度胶囊 |
| `.tag` / `.tag.strong` | `styles/global.css:178-191` | 胶囊基座；`.strong` = accent 描边 + accent-strong 字 |
| `.btn` / `.btn.ghost` / `.btn.small` | `styles/global.css:55-78` | 线条风按钮（透明底 + 1px 描边），悬浮给 `--shadow-hover` |
| `.icon-btn` / `.btn.small.icon-btn` | `styles/global.css:104-107` | 22×22 方钮基座 |
| 窄屏隐藏大纲钮 | `styles/ide-shell.css:172` | `@media (max-width:1100px) { .rail-toggle-btn { display:none; } }` |
| 图标登记处 | `src/web/frontend/asset/icon/index.tsx` | 已有 `reload`(:112)、`eye`(:79)、`dots`(:99)、`pane-side`(:118)、`pane-center`(:126)、`pane-full`(:134) |
| 完整度胶囊组件 | `src/web/frontend/pages/entries/CompletenessPill.tsx:87` | `<button class="tag cmp-pill …">` |

---

## 二、当前观感为什么「很奇怪」——成因分析

> 下面的尺寸都是 `.tool/77/probe-current.log` 里对**真实 app** 量出来的（不是估的）。

### 症状：顶栏右端这一排长这样

```
[ 完整度 100% ▾ ] [ ☰ ] [ 👁 ] [ ⋯ ]   [ ⟳ ]
   90×22 胶囊     22×22  22×22  22×22   29×22 ← slot 外
```

> 真实 app 实测（`.tool/77/probe-current.log`，临时 HOME 起的服务，不碰主人数据）：
> slot 渲染宽 164px，四颗控件 + slot 外的刷新键整排占宽 **201px**。
> 真实截图：`.tool/77/before-current.png`。

### 成因 ① —— 一排里出现**两种宽度的同款描边方钮**（最刺眼）

刷新键 class 是 `btn small ghost`，**没挂 `icon-btn`**，于是 `.btn.small` 的 `padding: 0 8px` 照算，
渲染成 **29×22 的横条**；左边三颗挂了 `icon-btn`，是 **22×22 的方钮**。
四颗控件长得几乎一样、但有两颗宽度不同，还带着同样的 1px 描边 —— 视觉上就是「排版没对齐」，
这是「看着很奇怪」最直接的来源。

### 成因 ② —— 按下态的表达**与同排控件割裂**

「收起右侧大纲」按下时的真实样式是 **三条规则叠加**的结果（实测自真实 app）：

| 规则 | 位置 | 特异性 | 贡献 |
|---|---|---|---|
| `.topbar-act.on` | `styles.css:815` | (0,2,0) | `background: --hover` / `border-color: --line-strong` / `color: --ink` |
| `.btn.ghost.on` | `styles.css:1880` | **(0,3,0)** ← 最高 | `background: --hover` / `color: --ink` |
| `.icon-btn.on` | `styles.css:2933` | (0,2,0) | `color: --accent` / `border-color: --accent` |

叠加结果是 **accent 描边 + `--hover` 实心底 + 墨色字**，而同排其它 ghost 钮是
**透明底 + 弱线描边**。同一个「幽灵钮」家族里，一颗**彩色描边 + 灰实心底**、三颗**空心弱线** ——
读起来像控件坏掉了 / 状态没统一。

> 附带一个代码层的坑：`on` 这个 class 名的语义是反的（`railCollapsed ? '' : ' on'`，
> 即 **大纲「展开」时才是 `on`**），看代码和看界面都得倒推一遍。
>
> 另外 `.topbar-act` 里写的 `width/height:26px`（`styles.css:814`）是**死代码** ——
> 被更高特异性的 `.btn.small.icon-btn`（`global.css:106`，宽 22px）与 `.btn.small`（`global.css:78`，高 22px）盖掉，
> 真正渲染是 **22×22**。

### 成因 ③ —— 完整度 pill 与 icon 钮**不同重**

完整度是 999px 胶囊 + **accent 描边**（`--accent #4b6b8a`）+ 11px 字，90px 宽；
旁边三颗是弱线描边的 22×22 方块。同一排里一个彩色药丸 + 三个灰色小方块，
视觉重量比约 3:1，但它们在结构上是**并列的同级控件** —— pill 看起来「像标签」而不「像控件」。

### 成因 ④ —— 五种语义**并排等重**，没有分层

「完整度（信息）｜大纲（开关）｜打码（开关）｜更多（菜单）｜刷新（全局动作）」，
唯一的视觉节奏是固定的 6px / 8px 间距。用户扫一眼分不出哪颗是开关、哪颗是菜单、哪颗是刷新。

### 成因 ⑤ —— 间距节奏是 **6 / 8 / 6 / 8** 混用

`.crumbs` gap 8px，`.topbar-actions` gap 6px，slot 与刷新键之间又是 8px ——
四种间距交替出现，**看不出「刷新键和 slot 是一组」还是「刷新键是独立的」**。

### 成因 ⑥ —— 局部控件与全局控件**位置倒挂**

刷新是**全局**动作，却排在最右边、离屏幕边缘最近；条目动作（完整度 / 大纲 / 打码 / 更多）是**局部**的，
反倒排在它左边。全局与局部的相对位置没有表达。

### 成因 ⑦ —— 图标与侧栏**撞车**

- 顶栏「收起右侧大纲」用 antd `MenuOutlined`（☰），而**侧栏「收起为 icon 轨」也是 ☰**（#71 已把两颗挪到搜索框后），
  同一页里两个 ☰ 含义完全不同；
- 顶栏「打码显示」用 👁，而**侧栏「完全隐藏侧栏」也是 👁** —— 同页两个 👁 含义不同。

---

## 三、四版原型

四个文件都在本目录，**自包含**（CSS 全内联、不引构建产物），双击即可打开：

| 文件 | 一句话 | 槽位内容（从左到右） | 实测整排占宽 |
|---|---|---|---|
| `v1-unified-square.html` | **统一方钮** | 完整度 · 大纲 · 打码 · 更多 · **刷新** | **202px**（现状 211px，**省 9px**） |
| `v2-grouped-layers.html` | **三段分组** | 〔完整度〕｜〔大纲 打码〕｜〔更多 刷新〕 | **202px**（省 9px，与 V1 同宽） |
| `v3-bare-icon.html` | **裸图标** | **刷新** · 完整度 · 大纲 · 打码 · 更多 | **196px**（省 15px） |
| `v4-labeled-switch.html` | **文字标签** | 〔完整度〕｜〔**大纲** **打码**〕｜〔更多 刷新〕 | **268px**（宽 57px）；窄屏折叠回 **194px**（省 17px） |

> 「整排占宽」= slot 渲染宽（含组内 gap / 组间留白）+ slot 外的按钮 + 两者之间的 gap，
> 四版探针实测（`.tool/77/probe-prototypes.log`）。「现状 211px」是四版共用的 before 复刻条的实测值，
> 与真实 app 探针（`.tool/77/probe-current.log`：那条目的完整度是 0%、pill 只有 80px，故整排 201px）互相印证。

每个文件顶部都有一段 **① 现状（before）** 的同款顶栏复刻，方便横向比较；
所有版本都**包含刷新键进 slot 之后的样子**（主人第一条要求）。

### 逐版要点

#### V1「统一方钮」—— 最小改动，先把「长得不一样」解决
- **解决**：成因 ① ② ⑦。刷新键从 slot 外（`App.tsx:341`）搬进 slot，改挂 `icon-btn` → 22×22 方钮；
  `.topbar-act.on` 从「实心块」改成「accent 描边 + accent 字」（形状统一）；
  大纲钮图标 ☰ → 站内已有的 `pane-side`（右侧面板），避开侧栏 ☰ 撞车。
- **不解决**：成因 ④（语义分层）。五种语义仍并排等重。
- **代价**：无（反而省 9px）。

#### V2「三段分组」—— 给 slot 一个层级
- **解决**：成因 ④ ⑤ ⑥。slot 内三段：**元信息**〔完整度〕｜**视图开关**〔大纲 打码〕｜**动作**〔更多 刷新〕。
  段内 4px 紧排，段间 8px + 一根 1px 弱竖线（`--line`，14px 高，两侧留白）。
  完整度胶囊降一档描边（`--line-strong` + `--accent-strong` 字），不再像主按钮。
- **竖线的性质**：是**分组符**，两侧都是空白，不贴着任何控件边 —— 与本仓「禁侧边 border 高亮」的规矩不冲突。
- **代价**：无（202px，与 V1 持平）。

#### V3「裸图标」—— 把「控件墙」拆掉
- **解决**：成因 ① ③ ⑤。一排描边方钮（4 颗 22×22 带框方块 + 1 枚彩色胶囊）是当前最刺眼的部分。
  V3 全部**去框**：默认纯图标 + `--mid` 字，hover 才出 `--hover` 底 + `--ink` 字，
  开/关态**只改字色**（accent）—— 形状永远一致，状态靠颜色说。
  完整度也退成裸 chip（无描边，accent 字）。
- **代价**：**可发现性下降**（没框 = 看起来不像按钮）。新用户要靠 title 猜。整排最窄（196px）。

#### V4「文字标签」—— 补可发现性
- **解决**：成因 ⑦ 与 V3 带来的可发现性缺口。给两个**语义含糊的视图开关**加 11px 短文字（「大纲」「打码」），
  动作类（更多 ⋯ / 刷新 ⟳）仍保持纯图标。
- **窄屏**：现状是「≤1100px 整颗**隐藏**大纲钮」（`ide-shell.css:172`），V4 改成「**不隐藏、只换形态**」——
  文字标签折叠回纯图标，控件还在。
- **代价**：宽屏 268px，比现状宽 57px（窄屏折叠后 194px，反而更窄）。

### token 沿用情况（四版都没引入任何新值）

| token | 值 | 用在哪 |
|---|---|---|
| `--ink` | `#14161a` | hover 后的字色 |
| `--mid` | `#635f59` | 裸图标的默认字色（V3） |
| `--accent` | `#4b6b8a` | 开态字色 / 开态描边 / 焦点圈 |
| `--accent-strong` | `#3d586f` | 完整度 chip 的字色 |
| `--accent-soft` | `#eef2f6` | 仅用于原型页自身的标签底 |
| `--soft-2` | `#eeeceb` | 侧栏版本号底 / 假正文条 |
| `--paper` / `--soft` | `#ffffff` / `#f9f8f7` | 顶栏底 / 页面底 |
| `--line` | `rgba(55,53,47,.09)` | 普通描边、**分组竖线** |
| `--line-strong` | `rgba(55,53,47,.16)` | hover 后的描边 |
| `--hover` | `#eeeceb` | hover 底（仅 V3 用；V1/V2/V4 保持 ghost 空心） |
| `--shadow-hover` | `0 0 0 3px rgba(75,107,138,.12)` | 唯一的悬浮反馈光（V3 裸图标刻意不用） |
| `--fs-core` / `--icon-sm` | `12px` | 字号 / 图标尺寸 |
| `--radius-btn` | `8px` | 按钮圆角（`.btn.small` 自身收成 6px） |

**没有引入**：新的色值、新的圆角、新的阴影、新的字号、新的图标（`pane-side` / `reload` / `eye` / `dots`
都是站内 `asset/icon` 已登记的）。
**没有回退** #74 / #75 / #76 的成果：本轮完全没碰生产代码。

---

## 四、推荐哪一版

### 推荐：**V2（三段分组）**，以 V1 为落地形态、以 V3 的「着色即状态」为开关态表达

**理由：**

1. **主人点名的两条都落地了**：① 刷新键进 slot（V2 里在「动作」段）；② 整个工具栏重新设计（三段分层 + 规格统一）。
2. **改动面可控**：V2 = V1 的规格统一 + 三段分组，落地时基本只动
   `App.tsx`（搬刷新键）、`EntryTopActions.tsx`（分组 + 刷新键渲染）、`styles.css`（`.topbar-actions` / `.topbar-act.on`）。
   不需要改 `ide-shell.css` 的窄屏口径。
3. **解决了「很奇怪」的主要来源**（成因 ① ② ④ ⑤），而且**不牺牲可发现性**（不像 V3 那样纯去框），
   也不像 V4 那样把顶栏撑宽 41px。
4. **保留 V3 的一个优点**：开关态用「着色」而不是「填色块」—— 这是现状 `.topbar-act.on` 看着别扭的根因之一。

**备选与取舍：**

| 场景 | 建议 | 理由 |
|---|---|---|
| 想要最轻、最像 Notion | **V3** | 196px 最省，一排纯图标非常干净；代价是新用户可发现性下降 |
| 想要一眼看懂每颗钮 | **V4** | 唯一带文字的版本；代价是宽 41px（窄屏已折叠方案） |
| 只想最小改动、先消掉「两种宽度」 | **V1** | 202px，改动最小；解决不了语义分层 |
| **默认推荐** | **V2** | 分层 + 不加宽 + 不牺牲可发现性 |

> 如果主人看完觉得「还是太花」，最直接的下一刀是**在 V2 的基础上把段②的描边也去掉**（退化成 V3 的裸图标，
> 但保留 V2 的三段分组与顺序）—— 也就是 **V2 × V3 的混合版**，本轮没单独立文件，落地时很好拼。

---

## 五、落到生产代码需要动的文件清单

> 本轮**一个都没动**。以下是下一轮落地时的清单。

### 必改

| 文件 | 改什么 |
|---|---|
| `src/web/frontend/App.tsx:340-343` | 把刷新键从 `.crumbs` 里**搬进 `.crumbs-slot`**（或让它和 slot 里的动作组同段）。刷新键现在 `<button className="btn small ghost">`，需要挂 `icon-btn` 才变成 22×22 方钮（V1/V2/V4）；V3 则是裸图标。`refreshAll`（`App.tsx:190-193`）逻辑不动。 |
| `src/web/frontend/pages/entries/EntryTopActions.tsx:41-78` | `.topbar-actions` 内部按 V2 分三段（`<span class="grp">` × 3）；把刷新钮一起渲染进来（V1/V2/V3）或留在 App 侧（更简单：App 侧渲染刷新钮，EntryTopActions 只管条目动作）。`slotRef` / Context 机制不动。 |
| `src/web/frontend/styles.css:813-815` | `.topbar-actions` 的 gap；`.topbar-act.on` 改成「accent 描边 + accent 字、不填色块」；`.topbar-act` 的 `width/height:26px` 是**死代码**（被更高特异性盖掉），可以顺手删掉或改成 22px 以免误导。 |
| `src/web/frontend/styles.css:812` 附近 | 若采纳 V2/V4 的分组竖线：新增 `.grp` / `.grp + .grp::before`（1px `--line`，14px 高，两侧留白）。**注意**：是分组符，不得贴在任何控件边上。 |

### 可能改（看主人选哪版）

| 文件 | 改什么 |
|---|---|
| `src/web/frontend/pages/entries/EntryTopActions.tsx:48-57` | 大纲钮图标：`MenuOutlined`（☰）→ 站内 `asset/icon` 的 `pane-side`，避开与侧栏 ☰ 撞车（`EntryTopActions.tsx:12` 的 import 也要改）。 |
| `src/web/frontend/pages/entries/EntryTopActions.tsx:58-67` | 打码钮图标：`EyeOutlined` / `EyeInvisibleOutlined` → 站内 `eye` 图标（与侧栏 👁 区分），或采纳 V4 的文字标签。 |
| `src/web/frontend/styles/ide-shell.css:172` | 若采纳 V4 的窄屏口径：「≤1100px 整颗隐藏大纲钮」→「不隐藏、标签折叠成纯图标」。 |
| `src/web/frontend/styles.css:818-821` / `CompletenessPill.tsx:87` | 若采纳 V3 的「裸 chip」：去掉 `.tag.strong` 的 accent 描边，只留 accent 字。 |
| `src/web/frontend/pages/entries/EntryTopActions.tsx:50` | `.on` 的语义反着（`railCollapsed ? '' : ' on'`），落地时建议改成语义直白的状态名（如 `is-open`），避免下一次再被误读。 |

### 测试要跟着改

- `tests/web-entry-head.mjs` —— #71 时已按「新落位口径」改写过，顶栏结构变了要同步。
- `tests/web-doc.mjs`（窄屏用例）—— 顶栏内容变多/变少的溢出断言要复核。
- `tests/unit/ui-readability.test.mjs` —— 若有对顶栏控件色/底色的对比度断言，新配色要复核。

---

## 六、证据

| 位置 | 内容 |
|---|---|
| `.tool/77/probe-current.mjs` / `probe-current.log` | **真实 app**（临时 HOME，不碰主人数据）的顶栏探针：每颗控件的真实宽高 / 描边 / 底色 / 字色 |
| `.tool/77/before-current.png` | 真实 app 顶栏截图（before） |
| `.tool/77/shoot-prototypes.mjs` / `probe-prototypes.log` | 四版原型的渲染探针 + 尺寸测量 |
| `.tool/77/v*.png` / `v*-stage*.png` | 四版原型截图（全页 + 分段） |
| 本目录 4 个 `.html` | 四版原型本体（入库） |
