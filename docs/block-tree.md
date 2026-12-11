# 条目底层：值 + 结构树（设计 v3）

> 状态：**已完成**（2026-12-04，schema v12/v13 / 任务 #76–#83）。
> 旧 group 模型文件 `shared/fields/structure.ts` 已删除，迁移层与读侧都只认结构树。
> 取代 `docs/ui-modular-drag.md` 里「group 是字段 + 版式 JSON + 网格」那一套。
>
> 决策三条：
> 1. **group 不再是字段类型**。条目 = 值 + 一棵有序的**结构树**；容器只是「有子节点的行」。
> 2. **块可以并列、比例可拖**（Notion 的列）：拖到另一块的侧边就并排，并排的两块之间有可拖的分割线。
> 3. **条目自包含**：v15 起没有模板；条目只拥有自己的行，新条目可空白或从现有条目复制结构。

---

## 一、为什么换

现在「一个字段在哪」被记了三遍，而且分属三个地方：

| 事实 | 存在哪 | 代价 |
| --- | --- | --- |
| 属于哪个组 | 父组的 `keys` 引用列表 | 读侧反向推导 `parentOf`、断环、认孤儿 |
| 在组里第几 | `ext.order.groups[gid]` | 换序写版式、移组写结构，两条保存链 |
| 多宽多高在哪一格 | `ext.layout.groups[gid].layouts[bp]` | 每断点一份坐标；每次读 `reconcile`；拖完 `repack / snap / grow` |

group 之所以「特殊」，是因为它是一个**拿引用列表当值的字段类型**。于是不属于任何组的字段要靠伪容器（`__flat__` / `__ungrouped__`）到处兜底；嵌套组的成员会被只认顶层的函数静默丢掉；移动语义按「拖的是谁」分叉。

Notion 的底层只有一句：**块 = `{type, props, children[]}`，位置就是 children 的顺序**。没有版式 JSON，没有坐标，没有「未分组」。

---

## 二、模型

```
entry
 ├─ values    { key: value }         ← 不变：密文落盘、完整度、--set key=value、导出，全部照旧
 └─ structure  有序树（就是 entry_fields 的行）
      row = { key, kind, type, label, hint, parent, sort, props }
```

### 两种行

| kind | 有值 | type | props |
| --- | --- | --- | --- |
| `field` | ✅ `values[key]` | `FIELD_TYPES`（不再有 `group`） | 字段自己的属性（options / maxRows / …） |
| `container` | ❌ 不进完整度、不进 `--set` | — | `layout` / `title` / `collapsed` / `ratios` |

- **归属是孩子自己的属性**（`parent` 列），不是父亲的引用列表。
- **顺序就是 `sort`**（兄弟间密集整数），没有第二份。根节点的子节点就是正文——「平铺区」消失。
- 容器是**行**，不是字段类型：它没有值，也不参与任何字段类型的注册表。

### 两种容器布局

| `props.layout` | 形状 | 关键属性 |
| --- | --- | --- |
| `stack`（缺省） | 子块纵向排；可有标题（折叠小节） | `title?`、`collapsed?` |
| `row` | 子块**并列成列**；列间有可拖的分割线 | `ratios: number[]`（长度 = 子节点数，和为 1） |

`row` 的每个子节点是一列。列里只有一块时不需要容器；一列要放多块时，那一列是一个 `stack` 容器。
窄屏（< 720px）`row` 退化成 `stack`：响应式交给 CSS，不存断点坐标。

---

## 三、并列与比例拽线（Notion 手感）

**并列不是先建「行容器」再往里放，而是拖出来的。**

### 落点：四个方向

拖一个块悬在另一块上时，按指针位置给四种落点：

| 指针在目标的 | 反馈 | 松手 |
| --- | --- | --- |
| 上半 / 下半 | 横向蓝线（上缘 / 下缘） | 插到它**前面 / 后面**（同父 = 换序；异父 = 移入并插位） |
| 左侧 / 右侧（各约 22% 宽，块宽 ≥ 160px 才成立） | 竖向蓝线（左 / 右） | 与它**并排**（见下） |
| 容器正文（不是它的某个子块） | 容器整块高亮 | **放进**这个容器（接尾） |

容器正文平时**不画任何落点提示**（每个 group 底部常驻一条「拖到这里 = 放进这个容器」太刻意）。
卡片模式下 group 是**范围线**，干脆不接落点：拖到竖线上会落到正文末尾（根），编排分组靠
「点虚线新建分组 + 弹窗勾选字段」。

空分组在正文里只留一句「这个分组还没有字段」（不是落点条，也不看拖拽态）。

### 卡片模式的视觉层级：不靠线框

卡片模式（`variant="card"`）里，层级只由**字号字重 + 缩进**表达，任何一层都不画外框：

- 条目卡片本身不套框、顶栏不画分隔线（`.card.entry-card`）；
- 容器（group）静止 / hover / 拖拽中都不画框，嵌套容器也不画（`.panel:hover`、`.panel.nested` 已去掉）；
- 块（字段）hover 只给块头一层浅底，不给整块描边；
- 「原始资料」折叠条不套框、不铺底；
- 层级线索：小节标题 13px/700，字段名 12px/500，字段描述 12px 中灰，子块比小节标题缩进一档。

字段块头只有「字段名 + 一句描述」：不显示 key，也不显示 `optional` / `avoid` 这类内部标记
（key 与填写策略在「编辑字段属性」里）。描述以结构行的 `hint` 为准，字段定义里的 `hint` 兜底。

「并排」怎么落：

- 目标块的父容器是 `stack` → 就地包一层 `row`，两块各占一半（`ratios: [0.5, 0.5]`）；
- 目标块的父容器已经是 `row` → 成为它旁边的一列（`ratios` 重新按列数等分）；
- 目标块在某个 `row` 里、而指针落在它**上/下缘**（想往这一列里再加一块）→ 给这一列包一层 `stack`，两块上下排。

### 自动解散（树里不残留空壳）

- `row` 只剩一列 → 拆掉 `row`，子块提升到上一层；
- 作为列的 `stack` 只剩一块且没有标题 → 拆掉 `stack`，那一块直接当列。

（与 blocknote 的 `children.dissolve` 同一口径。）

### 比例拽线

- 相邻两列之间有一条**竖向分割线**：平时不可见，hover 浮现 6px 热区。
- 拖动改 `ratios[i]` 与 `ratios[i+1]`，**两者之和不变**；双击 = 这两列等分。
- 用**指针事件**实现（不是 HTML5 DnD）→ 触屏也能拖；拖动中只改本地预览，**松手才落盘**
  （与今天「拖宽只改本地、松手写」同一条纪律）。
- 最小列宽 12%：拖到头就停，不会把一列拖没。
- **纵向没有比例拽线**：块高由内容决定（Notion 也如此）。若以后要「一列里上下两块按比例分高」，
  那是 `stack` 的 `props.ratios`（行高比）——需要再加，不在第一版。

### 四象限

一个预设：`row(0.5, 0.5)` → 两个 `stack`（标题「象限一 / 象限二」）→ 各两块空文本块。
拖块进某个象限的正文即归位；拖到象限的左/右侧即与它并排（成为第三列）。

---

## 四、拖拽关系（全部归一成同一个操作）

**`move(key, parent, before?)`** —— 换序、进容器、成为新列、容器嵌套、回到顶层，都是它；
「并排」只是在 `move` 之上多带一个 `side: 'left' | 'right'`，由服务端决定要不要包 `row` / `stack`。

| 拖起 | 落到 | 服务端动作 |
| --- | --- | --- |
| 任意块 | 另一块的上/下缘 | `move`（同父换序 / 异父移入并插位） |
| 任意块 | 另一块的左/右侧 | `move` + `side`（必要时包 `row` / `stack`） |
| 任意块 | 容器正文 | `move` 到该容器（接尾） |
| 分割线 | — | `block-set --ratios` |

键盘：Alt+↑↓ 换序，Tab 缩进（成为上一个兄弟的子块），Shift+Tab 提升一层，
Alt+←/→ 与上一个/下一个兄弟并排。

引擎与壳沿用今天写好的形状（落点栈 + 块壳）：

- 载荷从 `field | group` 收敛成一种 `block`（带 `container: boolean`）；
- 落点上下文从「上/下半」扩成 `edge: 'before' | 'after' | 'left' | 'right'`；
- 字段块壳与分组壳合成**一个块壳**（有 children 就是容器，`layout` 决定 stack / row）。

---

## 五、CLI / HTTP（面板能做的 CLI 都能做）

```
nx-sk entry fields                         # 打印结构树（缩进 = 层级）
nx-sk entry block-move --key K --to <容器key|root> --before <key> [--side left|right]
nx-sk entry block-add --kind field --type text --label 名 --parent <容器> --before <key>
nx-sk entry block-add --kind container --layout row|stack --title 小节
nx-sk entry block-set --key K --title 小节 --collapsed=true
nx-sk entry block-set --key K --ratios 0.3,0.7
nx-sk entry block-remove --key K           # 容器：子块提升到上一层；字段：归档（值保留）
nx-sk entry block-restore --key K
```

> 实现备注（#76）：「移动条目」（条目在文件夹树里换父级）已经占用了 `entry move`，
> 所以块移动的动词定为 `entry block-move`；旧的 `entry field-move` 保留为它的别名一个版本。

- `entry get / update --set key=value` **不变**：写值仍然按 key 落 `values`。
- 未知键自动登记：在根节点末尾补一行 `field`（与今天同一条纪律）。
- 模板：`template add --fields` 收一棵种子树（`children` 嵌套）；`--groups` 改名 `--containers`。
  条目创建时深拷贝；之后两边独立；`templateFieldId` 只作出身标记。

---

## 六、迁移（schema v12）

`entry_fields` 加 `kind` / `parent` / `sort` 三列，回填规则（一次性、可往返验证）：

1. `type='group'` 的行 → `kind='container'`，`props = { layout: 'stack', title: label, collapsed }`。
2. 叶子行：`parent` = 引用它的组 key（没有则 null = 根）；嵌套组同理。
3. `sort`：按 `ext.order`（panels → 各组顺序）摊平；没有 ext 就按字段字典顺序。
4. 清空 `entries.ext` 的 `layout` / `order`（列保留，给以后的小偏好）。

回填后做一致性断言：每个字段恰好出现一次、`parent` 指向存在的行、无环、字段总数不变。

---

## 七、会删掉什么

- `shared/blockLayout.ts` 整套（版式 JSON、reconcile、repack、snap、grow、panels、断点）
- `shared/entryExt.ts` 的 layout/order；`shared/fields/structure.ts` 的 group 推导（已删除）；`core/fields/group/`、`components/fields/group/`
- `FLAT_SECTION_ID` / `__ungrouped__`、空组兜底、嵌套组补丁（`boardTree.ts`）
- `react-grid-layout` 依赖与 `blockBoard/grid.tsx`；`field-move` 的 keys + hint 逻辑

会留下：落点栈引擎（`dnd/engine.tsx`）、自动滚动、块壳、模块化结构测试。

---

## 八、风险与分步

| 风险 | 对策 |
| --- | --- |
| 迁移丢结构 | 回填后断言「字段一个不少、无环、层级与旧 keys 一致」；先在临时库上跑全量单测 |
| 并排的隐式建容器写错树 | 「包 row / 包 stack / 解散」三个动作各写一条单测（给定树 → 期望树） |
| CLI 语义变化 | `--to` 从「组 key」变成「容器 key / root」，`field-move` 保留为别名一个版本 |
| 一次动太多 | 分三步走，每步都能单独验证（见下） |

1. **服务端**：v12 迁移 + 树操作（move / block-add / block-set / block-remove，含 side 与解散）+ 单测。CLI 与 HTTP 同源，浏览器还不动。
2. **面板**：按树渲染（一个块壳 + stack / row + 分割线拖拽 + 四方向落点 + 键盘），删掉网格与版式。
3. **清理**：删上面「会删掉什么」里的文件与依赖，更新文档 / skill 引用 / CHANGELOG。


---

## 九、实现现状（2026-12-04）

已完成：

- **schema v12**：`entry_fields` 的 `kind / parent / sort` 三列；`v12-apply.ts` 回填 + 一致性断言 + 幂等。
- **纯函数层**：`src/shared/structureTree.ts`（move/add/set/remove/restore/dissolve/validate/buildTreeFromDefs/treeToDefs）。
- **写库**：`src/core/db/entry-tree.ts::writeEntryTree`（整棵行集差异写，归档 = meta.detached）。
- **CLI / HTTP**：`entry block-move / block-add / block-set / block-remove / block-restore`；
  （`entry move` 已被「移动条目」占用，块移动的动词是 `block-move`）。
- **面板**：`BlockShell` 一个壳（字段 / stack / row）+ `RowColumns` 比例拽线；四方向落点；
  键盘 Alt+↑↓ / Tab / Shift+Tab / Alt+←→；四象限预设；拖一次 = 一次 `/blocks/move`。
- **已删除**：`src/shared/boardTree.ts`、`blockBoard/grid.tsx`、`GroupShell.tsx`、
  `dnd/context.tsx`（更早）、`react-grid-layout` 依赖、`entry field-move` 别名。

第 3 步收尾（任务 #83，已完成）：

- `src/shared/fields/structure.ts` 已删除；`freeGroupKey` 移入 `src/shared/defTree.ts`。
- 迁移层 v6-apply 只用到 `freeGroupKey`（实现逐字保留，回填结果不变）；v12/v13-apply
  本来就是自包含的树回填，不依赖旧文件。
- `core/render.ts` 的字段过滤只认 `isContainerDef`；`core/store.ts` 读侧不再兜底旧容器。
- 测试：`normalizeStructure` 用例改为 `normalizeDefTree`；`field-structure` 的 gone 清单
  登记 `src/shared/fields/structure.ts`；db-v12 / db-v13 的真实库副本回填对照保持全绿。
- `grep -rn "fields/structure" src` 为空。

第 3 步已完成的部分（任务 #80 schema v13、#81 编辑器与版式退役）：

- `template_fields` 加 `kind / parent`（`sort` 改作兄弟序）；v13 迁移把 `type='group'` 的行
  折成 `kind='container'`（成员按旧 keys 归 parent，嵌套组递归），断言字段数不变 / parent
  存在 / 无环 / 幂等。
- 模板字典的归一入口换成 `normalizeDefTree`（`src/shared/defTree.ts`）：历史「group + keys」
  或「字段带 group 属性」的形状在这一层折一次，之后运行时不认旧形状。
- **group 不再是字段类型**：`FIELD_TYPES` 删除 `group`；`src/core/fields/group/`、
  `src/web/frontend/components/fields/group/` 两个目录删除。
- **编辑器按树渲染（#81）**：`dictEditor` 的面板 = 顶层容器行、行 = 全部后代（嵌套容器
  带「容器」徽标与缩进）；拖拽 = 整份 `fields` PATCH（树形状，数组顺序即先序）；
  groupList / groupIndex / 台账 groups 全部直读容器行，`projectedFields` 从模板读侧退役。
- **网格版式全退役（#81）**：`shared/blockLayout.ts`、`shared/entryExt.ts` 删除；
  `template --layout / --clear-layout`、`entry update --layout / --clear-layout`、
  entries.ext 读写全部退役（`templates.layout` 列保留但恒 null，等 v14 清列）。
