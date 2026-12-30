# 任务 #79 第 7 轮 · 顶栏工具栏落地方案 C（全无框 + 迷你进度条）

> 轮次：#79（第 7 轮，派生自 #71 → #73 → #75 → #76 → #77 → #78 → #79）
> 主人原话：
> 「**方案c实施**」
>
> 本轮口径：**把第 6 轮的 C 版（`c-all-bare`）真正落地到生产代码**。
> 第 6 轮只出了 4 版原型、没动工具栏生产代码；C 版是其中唯一被点名要实施的一版。

---

## 一、主人原话 → 理解 → 落地范围

主人第 6 轮说了两件事：「没有一个满意」（工具栏整体仍被否）+「完整度显示不要胶囊 border」
（第 6 轮已落地生产代码）。第 7 轮只说了「方案c实施」，指的是**第 6 轮四个原型里的 C 版**
（`docs/evidence/2026-12-30-round6-prototypes/c-all-bare.html`），而不是第 6 轮的推荐 A 版
（第 6 轮 README 第四节推荐 A，但主人选的是 C）。

C 版的一句话口径（第 6 轮 README 第三节 C 行）：

> 「第 5 轮 V3 的完成态：图标全去框 + 完整度换成『文字 + 34px 迷你进度条』（信息不丢）。
> 开关态只用 accent 字色，形状零变化。」

**四个形态特征逐条对照落地情况**：

| | C 版特征 | 本轮 | 落地位置 |
|---|---|---|---|
| (a) | 图标钮全部去框：无边框、22×22、底色透明；默认 `--mid` 字色，hover 才出 `--hover` 底 + `--ink` 字色，focus-visible 保留 2px accent 焦点圈 | **已做** | `styles.css` `.app .crumbs .topbar-act` |
| (b) | 开关态只用颜色：`on` 态不再有实心底、不再有描边，只把字色改成 `--accent` | **已做** | `styles.css` `.app .crumbs .topbar-act.on`（另加一条 `.on:hover` 保持 accent 字色） |
| (c) | 完整度 = 纯文字 + 一根 34px 迷你进度条：3px 高、999px 圆角、槽 `--soft-2`、填充 `--accent`、`aria-hidden`；百分比用 `tabular-nums` + 600 字重 | **已做** | `styles.css` `.cmp-meter-mini` / `.cmp-pct`；`CompletenessPill.tsx` 加 span |
| (d) | 刷新键也去框：与其它裸图标同规格 | **已做（只去框，不搬家）** | `App.tsx` 刷新钮 class 补 `icon-btn topbar-act` |

### 范围锁死（任务书明令不做的事，本轮全部没做）

- **不动 caret**：完整度的「▾」保留。第 6 轮 README 第五节把 caret 去留列为**仍待主人拍板**的独立项，
  主人本轮只说「方案c实施」，没拍这一项 → 保持现状。**此项仍在待拍板清单里（见第六节）。**
- **不换图标形状**：C 原型里大纲钮画的是 `pane-side` 图标（避开与侧栏三横线撞车），
  本轮**继续用现有 `MenuOutlined`**，只改形态不改图形。**此项仍在待拍板清单里。**
- **不动 `.tag` 基类**（`styles/global.css:178-189`，全局标签别处还在用）。
- **不动 popover 内容与行为**（还缺哪些字段、点一条跳转、已排除项提示）——只改外层形态。
- **不动 #76 成果**（标签只在大纲、说明可换行）、**不动 #75 的加号钮**、**不动侧栏**。
- **不动「新建条目」兜底钮**（`EntryTopActions.tsx` 里 `sidebarCollapsed` 时那颗 `btn small`）。
- **不动 slot 机制**（`util/topbarSlot.ts` / `App.tsx` 的 `crumbs-slot` 位置）；刷新键留在 App.tsx 原位。
- **不加新 token**：只用既有 `--accent` / `--accent-strong` / `--ink` / `--mid` / `--hover` /
  `--soft-2` / `--line-strong` / `--icon-sm` / `--radius-btn`。
- **禁侧边 border 高亮、禁黑底色块**——本轮所有底色都是 `transparent` 或既有弱色 token。

---

## 二、逐文件改动与理由

### 1. `src/web/frontend/styles.css`（+40 / −3 行）

**a. `.topbar-act` 系重写为裸图标**（替掉原来两行 `.topbar-act` / `.topbar-act.on`）：

```css
.app .crumbs .topbar-act {
  width: 22px; height: 22px; padding: 0;
  font-size: var(--icon-sm);
  border: 0; border-radius: 6px;
  background: transparent; color: var(--mid);
  box-shadow: none;
  justify-content: center;
}
```

**为什么选择器要带 `.app .crumbs` 前缀**——这一排的按钮同时踩着三条会打架的既有规则：

| 既有规则 | 特异性 | 它会干什么 |
|---|---|---|
| `.btn.ghost:hover:not(:disabled)` | (0,4,0) | hover 时 `border-color: var(--line-strong)`、`box-shadow: var(--shadow-hover)` |
| `.btn.ghost.on` | (0,3,0) | on 态 `background: var(--hover); color: var(--ink)`（把实心底加回来） |
| `.icon-btn.on` | (0,2,0) | on 态 `color: var(--accent); border-color: var(--accent)` |

`.topbar-act` 裸写只有 (0,1,0)，压不住任何一条。所以：
- 基态用 `.app .crumbs .topbar-act` = (0,3,0)；
- hover 用 `.app .crumbs .topbar-act:hover:not(:disabled)` = (0,5,0)，压住 (0,4,0)；
- on 态用 `.app .crumbs .topbar-act.on` = (0,4,0)，压住 `.btn.ghost.on` (0,3,0) 与 `.icon-btn.on` (0,2,0)；
- on + hover 用 `.app .crumbs .topbar-act.on:hover:not(:disabled)` = (0,6,0)，保证「开着」时 hover
  仍然保持 accent 字色（否则会瞬间退回 ink，开/关读不出来）。

`.app .crumbs` 前缀同时覆盖**两处**位置：动作组里的三颗钮（portal 落在 `.crumbs-slot` 里）
与 App.tsx 的刷新键（`.crumbs` 的直接子元素）。

**b. `font-size: var(--icon-sm)`（12px）**：antd 图标（`MenuOutlined` / `EyeOutlined` / `ReloadOutlined`）
的尺寸由字色那侧的 font-size 决定。原来 `.topbar-act { font-size: 13px }` 被 `.btn.small { font-size: 11px }`
压掉了，实际渲染是 11px；而「更多」那颗走的是 `asset/icon` 的 SVG，由 `--icon-sm` 定为 12px——
两排图标大小本来就不齐。统一到 `--icon-sm` 后三颗一致，也与 C 原型一致。

**c. 迷你进度条 + 百分比数字**（新增两条规则，不动第 6 轮落地的 `.tag.cmp-pill` 去胶囊口径）：

```css
.cmp-meter-mini { width: 34px; height: 3px; flex: none;
  border-radius: 999px; background: var(--soft-2); overflow: hidden; }
.cmp-meter-mini > i { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
.cmp-pct { font-weight: 600; font-variant-numeric: tabular-nums; }
```

**d. `.act-sep`**（1px 弱竖线）：`.topbar-actions .act-sep { width: 1px; height: 14px; flex: none; background: var(--line-strong); }`
——C 原型里画了这根线（把「信息」与「动作」分开），但它**不在**第 6 轮 README「若选 C」的文件清单里。
本轮按 C 原型落地，**并明确记录此项为主人可撤回项**（撤掉省约 13px）。

### 2. `src/web/frontend/pages/entries/CompletenessPill.tsx`（+8 / −1 行）

按钮内容从「`完整度 {ratio}%` + caret」改成
「`[迷你进度条 span aria-hidden][完整度][百分比 span]` + caret」，即 C 原型的顺序（进度条在前）。

**保留的东西（一个没动）**：
- 仍是 `<button>` + antd `Popover`（trigger click / placement bottomRight / `aria-haspopup="dialog"` /
  `aria-expanded` / `aria-label` / `title` / caret 全部保留）——**没有换成 span**；
- 类名 `cmp-pill` 必须保留（`tests/web-entry-head.mjs:123` 断言 `.crumbs .topbar-actions .cmp-pill` 存在）；
- `strong` 语义保留：满 = `--accent-strong`、未满 = `--ink`（第 6 轮已落地，本轮没改回 mid）；
- popover 内部那根 `.rail-meter`（已填 / 共 total）**没动**——那是 popover 里的，不是顶栏里的。

### 3. `src/web/frontend/App.tsx`（+5 / −1 行）

刷新键 className：`btn small ghost` → `btn small ghost icon-btn topbar-act`。
`icon-btn` 让它落到 22px 宽（`.btn.small.icon-btn`），`topbar-act` 让它跟其它裸图标同规格。
**`btn` 类保留**：`tests/web-entry-head.mjs:109` 断言 `crumbs.querySelector('.btn')` 存在。
`onClick={refreshAll}` / `title` / `aria-label` 一律没动，**位置也没动**（仍在 `.crumbs` 里、slot 右边）。

### 4. `src/web/frontend/pages/entries/EntryTopActions.tsx`（+9 / −0 行）

- 给 `<MoreMenu>` 补 `buttonClass="topbar-act"`——「更多」那颗默认渲染成 `btn small ghost icon-btn`
  （`components/menu/index.tsx:157`），**没有改那个组件的默认类名**（它别处也在用），只是在这一个调用点补类。
- 完整度与图标组之间插入 `<span className="act-sep" aria-hidden="true" />`。

### 5. `CHANGELOG.md`（+21 行，一条 `[Unreleased]` 条目）

**不在任务书 §3 的清单里**，是本轮自己加的：仓库规范要求每个动生产代码的活补一条 changelog，
本链里 #71 / #75 两轮都补了（#77 纯原型、#78 原型 + 一处小改没补）。
格式与既有条目一致（`## [Unreleased] - 2026-12-30 <标题>（任务 #79）` + `### Changed`）。

---

## 三、实测数据（真实 app，临时 HOME，不碰主人数据）

探针：`.tool/79/measure.mjs`（同一套度量，baseline 与改动各跑一次）+
`.tool/79/verify-live.mjs`（15 条断言）。日志同目录。

### 改前 → 改后

| 指标 | before（基线 `36eaa8a`） | after（本轮） | 变化 |
|---|---|---|---|
| 整排占宽（slot 左缘 → 刷新键右缘） | **197.05px** | **236.58px** | +39.53px |
| 动作组自身宽 | 160.05px | 206.58px | +46.53px |
| 完整度盒 | 76.05×22 | **115.58×22** | +39.53px（迷你条 34px + 间隔） |
| 大纲钮 | 22×22，border **1px solid**，on 态 bg `rgb(238,236,235)` | 22×22，border **0px none**，bg 透明 | 去框 |
| 打码钮 | 22×22，border 1px solid | 22×22，border **0px none**，bg 透明 | 去框 |
| 更多钮 | 22×22，border 1px solid | 22×22，border **0px none**，bg 透明 | 去框 |
| 刷新键 | **29×22**，border 1px solid | **22×22**，border **0px none**，bg 透明 | 去框 + 收窄 7px |
| 迷你进度条 | — | **34×3**，radius 999px，槽 `rgb(238,236,235)`（`--soft-2`） | 新增 |
| 百分比数字 | — | `tabular-nums` + weight 600 | 新增 |
| 分隔线 | — | **1×14**，`rgba(55,53,47,.16)`（`--line-strong`） | 新增 |
| pageerrors | 0 | 0 | — |

第 6 轮基线的「整排 197px」在本轮复测为 **197.05px**，与上一轮记录一致。

### 开关态实测（on / off）

| 状态 | background-color | color | border |
|---|---|---|---|
| 大纲钮 on | `rgba(0, 0, 0, 0)`（透明，无实心块） | `rgb(75, 107, 138)`（`--accent`） | 0px / none |
| 大纲钮 off | `rgba(0, 0, 0, 0)` | `rgb(99, 95, 89)`（`--mid`） | 0px / none |

**形状零变化**：on 与 off 的盒尺寸、边框、圆角完全一样，只有字色不同。

### 与 C 原型的差异点（逐条）

| # | C 原型 | 本轮生产 | 为什么 |
|---|---|---|---|
| 1 | 大纲钮画的是 `pane-side` 图标 | 仍是 `MenuOutlined`（三横线） | 任务书锁死「本轮不换图标」；换图标要另开一轮（见第六节待拍板项） |
| 2 | 刷新键在 slot 内、四颗一体 | 刷新键留在 `.crumbs` 里（slot 右侧，隔 8px gap） | 任务书锁死「只去框，不搬家」；刷新键在所有页面都在，搬进条目页动作组会让非条目页失去刷新入口 |
| 3 | 完整度用 `<span class="cmp-plain">` | 仍是 `<button>` + antd Popover | 无障碍与既有断言（`aria-haspopup` / `aria-expanded` / `.cmp-pill`）要求；C 原型是静态 mock，没有 popover |
| 4 | 完整度没有 caret | **caret 保留** | 第 6 轮 README 把 caret 去留列为待拍板项，主人本轮没拍 |
| 5 | 完整度文字色统一 `--ink` | 满 = `--accent-strong`、未满 = `--ink` | 第 6 轮已落地的主人口径，本轮不改 |
| 6 | on 态 hover 时字色回 ink | on 态 hover 仍保持 accent 字色 | 「开着」必须在 hover 下也读得出来；原型里两条规则同特异性、后写的 `.on` 赢，效果与本轮一致 |
| 7 | mock 量得整排 242px | 生产实测 236.58px | mock 用的是原型字体，生产是 app 字体；差值来自文字宽度，不是设计差异 |

---

## 四、门禁结果

| 门禁 | 结果 |
|---|---|
| `pnpm lint` | **0 error / 13 warning**——13 条**全部**是同一条既有规则 `local/line-budget-warn`（文件超 600 行的提醒档），与第 6 轮同数同档，**非本轮引入**。13 个文件：`src/core/db/repo.ts` / `src/modules/entries/source-commands.ts` / `src/shared/fields/dbdesign/sql.ts` / `src/shared/fields/types.ts` / `src/shared/hub.ts` / `src/shared/structureTree.ts` / `components/appSidebar/index.tsx` / `components/fields/shortcut/library/index.tsx` / `components/fields/source/TaskComposer.tsx` / `components/fields/table/index.tsx` / `pages/entries/index.tsx` / `tests/unit/consistency.test.mjs` / `tests/unit/dbdesign.test.mjs`。本轮改的 5 个文件（styles.css / App.tsx / CompletenessPill.tsx / EntryTopActions.tsx / CHANGELOG.md）都不在提醒档内 |
| `pnpm typecheck` | exit 0 |
| `pnpm build` | exit 0 |
| `pnpm test:unit` | **537 全绿**（0 fail / 0 skip），与基线同数 |
| `pnpm test:web`（并行，默认跑法） | **40/40 全绿**（本轮并行没复现 flake；第 5/6 轮在未改动基线上都出现过并行 flake） |
| `pnpm test:web`（`--test-concurrency=1` 串行，本轮判定口径） | **40/40 全绿 0 fail**（最终一次 391s / 40 pass / 0 fail；本轮共跑了两轮串行，都 40/40） |
| emoji 禁令 | `.tool/79/emoji-scan.mjs` 扫本轮 4 个改动文件 + 本 README：**全部 clean**（无 `\u2600-\u27BF` / `\u1F300-1FAFF`；注释里「三横线」「眼睛」一律写成文字） |
| 真实浏览器验收 | `.tool/79/verify-live.mjs` **15 条断言全 PASS**（详见下） |

### 真实浏览器 15 条断言（`.tool/79/verify-live.log`）

1. 动作组完整（完整度 / 大纲 / 打码 / 更多）——PASS
2. 每枚图标钮 `border-width = 0px` / `border-style = none`——PASS（4 枚全过）
3. 每枚图标钮底色透明（无实心底）——PASS
4. 每枚图标钮盒尺寸 22×22——PASS
5. 完整度旁有 34×3 迷你进度条——PASS
6. 百分比数字 `tabular-nums` + weight 600——PASS
7. 完整度本身仍无边框、radius ≠ 999px（沿用 #78 口径）——PASS
8. 保留 `aria-label` / `aria-haspopup=dialog` / caret——PASS
9. 完整度与图标组之间有 1px×14 弱竖线——PASS
10. **on 态**：bg 透明 + color = accent + 无边框——PASS
11. **off 态**：字色回 mid，底色仍透明——PASS
12. 完整度 popover 可点开，内容与跳转不变（点「探针空字段」→ popover 收起 + 焦点落到该字段的 INPUT）——PASS
13. 窄屏（390px）不横向溢出：`documentElement.scrollWidth (390) <= clientWidth (390)`——PASS
    （390px 时侧栏仍是 264px 宽不自动收起，主区只剩 110px、顶栏自己横滚——**这是本轮之前就有的行为**，
    本轮没碰侧栏；不外溢到整页这一条是过的。）
14. 窄屏（760px）不横向溢出：`scrollWidth (760) <= clientWidth (760)`，且顶栏 `scrollWidth == clientWidth (480)`
    ——**整排 236.6px 在 760px 下放得下，不需要横滚**——PASS
15. pageerrors / console.error 为空（0 条）——PASS

### 截图（入库 4 张）

| 文件 | 内容 |
|---|---|
| `before-topbar.png` | 基线 `36eaa8a` 的顶栏：三颗描边方钮 + 29px 刷新键，on 态是实心灰块 |
| `after-topbar.png` | 本轮顶栏：全排零框、完整度带迷你进度条、1px 分隔线 |
| `verify-popover.png` | 完整度 popover 展开态（内容与跳转未变） |
| `verify-narrow.png` | 760px 窄屏（顶栏整排放得下，无需横滚；整页不外溢） |

探针脚本、日志与改前改后构建日志在 `.tool/79/`（不入库）。

---

## 五、留给主人拍板的项（本轮**没有**替主人决定）

1. **caret 去留**——「▾」仍在完整度右侧。第 6 轮 README 说它是「点开有下文」的唯一可供性提示；
   C 原型里没有它。删掉只需动 `CompletenessPill.tsx` 一行（+ 样式里 `.cmp-pill-caret`）。
2. **大纲钮的图标形状是否换成 `pane-side`**——C 原型用 `pane-side`（侧边栏图标）正是为了**避开与
   侧栏收起钮的三横线撞车**（两个三横线并排出现，主人第 6 轮批注里正是这个观感）。
   本轮按任务书锁死没换，现状仍是 `MenuOutlined`。`asset/icon` 里 `pane-side` 已经登记在册，随时可换。
3. **那根 1px 分隔线要不要留**——本轮按 C 原型加了（信息 / 动作分组）。撤掉能省约 13px。
4. **C 版可发现性下降的取舍**——无框之后这一排不再「看起来像按钮」，可发现性只能靠 hover 底色、
   `title` 与 `aria-label`。这是 C 版自带的代价（第 5 轮 V3 同样，第 6 轮 README 已写明）。
   若主人觉得点不动，把 hover 底色加重是最低成本的补救。
5. **整排变宽 39.5px（197 → 236.6px）**——主要来自迷你进度条（34px）。
   面包屑长时顶栏更早开始横滚（顶栏自带 `overflow-x: auto`，不会把整页撑出横向滚动）。
6. **刷新键要不要搬进 slot**——C 原型是搬进去的（四颗一体）。本轮按任务书锁死留在原位，
   于是它与动作组之间隔着 `.crumbs` 的 8px gap，视觉上仍是「两段」。要并成一段需动 slot 机制
   （`util/topbarSlot.ts` + `App.tsx`），且非条目页需要另找落点——建议下一轮单独拍。

---

## 六、诚实披露

- **有一处任务书没明说、我自己加的改动**：C 原型里那根 1px 分隔线（`EntryTopActions.tsx` +
  `styles.css` 的 `.act-sep`）。任务书 §3.4 明确允许加，只要在报告里说明——已在此说明，并列为可撤回项。
- **图标尺寸从 11px 变成 12px**（`.topbar-act` 改用 `font-size: var(--icon-sm)`）。
  原来写的 13px 被 `.btn.small` 的 11px 压掉、实际渲染 11px；本轮统一到 12px 与「更多」那颗对齐。
  这是量出来的偏差（两排图标本来不齐），不是审美改动。
- **构建会改全局 `nx-sk` 启动器**：`pnpm build` 里的 `link-local --auto` 把全局 `nx-sk` 指向本 worktree
  （原件已按收据备份）。本轮收尾前已用 `pnpm run unlink:local` 还原回主检出
  `D:/DevProjects/my/github/nx-sk`——worktree 被删后全局命令不会失效。
- **本 worktree 之前没有 `node_modules`**，本轮首次执行了 `pnpm install --prefer-offline`（离线命中本机 store，26s）。
- **CHANGELOG.md 补了一条**（任务书 §3 的清单里没有它）：本链里「动生产代码」的两轮
  （#71 / #75）都补了 changelog，#77（纯原型）与 #78（原型 + 一处小改）没补。
  本轮是动生产代码的整轮，按 #71 / #75 的先例补了一条 `[Unreleased]` 条目，格式与既有条目一致。
- `.tool/` 不入库（`.gitignore` 已含）；收尾前已拷到主检出 `D:/DevProjects/my/github/nx-sk/.tool/79/`。
