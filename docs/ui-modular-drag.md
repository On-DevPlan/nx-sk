> **已被取代（2026-12-04，schema v12 / 任务 #76–#78）**：条目底层换成**结构树**，正文板不再有网格与版式 JSON。本文保留作历史设计记录：其中「载荷协议 / 落点栈 / 壳与引擎分离」三条被沿用，「group 字段 + 版式 + 网格」已被 `docs/block-tree.md` 取代。

# UI 模块化与拖拽架构（设计 v2）

> v1（2026-12-03 上午）设计了「载荷协议 + 注册表」，落地了 `dnd/` 与面板可拖。
> v2 是任务 #74 / #75 的设计：把**壳**（shell）与**拖拽引擎**都做成与字段类型无关的一层，
> 让「组」真正成为一个**可拖、可排序、可嵌套、可接收**的组件，并把「拖入 / 拖出」的位置说清楚。
>
> 前提（用户口径）：**复杂字段的操作逻辑都委托给 peek 子页面**（grill / shortcut / source / md / table…），
> 主面板主要负责**呈现与编排**。所以正文板可以大胆做成「块板」：壳只提供槽位，
> 不需要为任何字段类型写特例。

---

## 一、参考仓库读到了什么（先读再设计）

| 参考仓库 | 读的文件 | 拿到的设计 |
| --- | --- | --- |
| **blocknote** `packages/core/src/schema/blocks/types.ts` `createSpec.ts` | `BlockSpec = { config, implementation }`；`layoutOnly` 布局块；`meta.draggable`；`dropsIntoChildren()`；`renderFrame`（框 + `slot` 挂子块） | **块 = 数据契约 + 渲染实现**；容器块（组）只画 frame，子块挂 slot；「拖到容器上 = 成为它的子块」是一条**声明**（`dropsIntoChildren`），不是每个容器各写一遍 |
| **pragmatic-drag-and-drop** `make-adapter/make-drop-target.ts` `ledger/lifecycle-manager.ts` | 落点注册表是 `WeakMap<Element, args>` + `data-drop-target-for-*` 属性；`closest()` 沿 DOM 往上收**一摞**落点（内 → 外），`canDrop` 过滤；窗口级 capture 监听统一拥有 dragover/drop/dragend；最内层落点的 dropEffect 生效 | **落点栈**取代「单个 over id」：块在面板里、面板在板里，嵌套关系由 DOM 决定而不是由每个组件手写冒泡；引擎只认「谁声明了能接」，不关心组件树 |
| **dnd-kit** `packages/react/src/sortable/useSortable.ts` | `useSortable({ id, index, group, accept, type, handle, element })`：可排序实体自己声明「我在哪个容器、排第几」，handle 与 element 分离 | 「换序」也是**声明**：块声明 `container + key`，落点按上/下缘给出插入位，容器自己重排 |

三条结论直接决定了 v2：

1. **壳是自动的**：字段类型只提供控件（`components/fields/<type>/`），壳（块头 / 把手 / 落点 / 测量 / 键盘）由 `BlockShell` 统一提供 —— 新增字段类型**零行**拖拽代码。
2. **组是布局块**：`GroupShell` = frame（标题行：把手 + 折叠 + 计数）+ slot（子块）。它和字段块用**同一套引擎**，
   区别只在载荷 `kind` 与落点动作。
3. **落点栈**：一次拖拽里，指针下面可能有「块（插到它上/下缘）→ 面板（放进这一组）」两层落点，
   由引擎取**最内层且接受该载荷**的那个，一个落点只做一件事。

---

## 二、目标架构（三层）

```
┌─ L2 领域层：拖拽关系（blockBoard/index.tsx）─────────────────────┐
│  一次落点 = (载荷, 容器, 目标块?, 上/下缘) → 一个动作           │
│  字段：同容器换序 / 跨容器移入并插位 / 移出到正文              │
│  分组：同父换序 / 嵌套进另一组 / 回到顶层                       │
├─ L1 拖拽引擎：src/web/frontend/dnd/ ────────────────────────────┤
│  payload.ts   载荷协议（kind: field | group）                    │
│  engine.tsx   DragProvider（元素注册表 + 窗口级 capture 监听）  │
│               useDraggable（把手；拖影 chip）                   │
│               useDroppable（落点：accept + 上/下缘 + 落点栈）   │
│  autoScroll.ts 靠近滚动容器边缘时自动滚                         │
├─ L0 壳层：src/web/frontend/components/blockShell/ ──────────────┤
│  BlockShell   字段块：块头（把手 / 标签 / key / 菜单）+ 槽位    │
│  GroupShell   分组块：标题行（把手 / 折叠 / 计数）+ 槽位        │
│  两者都只声明「我能被拖」「我能接什么」，不认识字段类型         │
└─────────────────────────────────────────────────────────────────┘
```

### 落点语义（一次拖拽一种语义）

| 落点 | 声明 | 接 field | 接 group |
| --- | --- | --- | --- |
| 字段块（`BlockShell` 根） | `{container: 组id, key: 字段key}`，按上/下缘 | 插到这个块的上/下缘（同组 = 换序；异组 = 移入并插位） | — |
| 分组标题行 | `{container: 父容器, key: 组id}`，按上/下缘 | 插到这个组的**前面/后面**（与组同级） | 同父换序；异父 = 移到这一层并插位 |
| 分组正文（slot） | `{container: 组id}` | 放进这一组（接尾；本组字段 = 挪到本组尾） | **嵌套**进这一组（接尾） |
| 平铺区（正文） | `{container: __flat__}` | 移出所有组（接尾） | 回到顶层（接在平铺区前/后） |
| 「放回正文」投放区 | `{container: __flat__}` | 移出所有组（没有平铺字段时才出现） | — |

**规则只有四条**，与字段类型无关：

1. 落到**块 / 组标题行**上 → 按上/下缘**插位**（同容器内是换序，跨容器是移入 + 插位）。
2. 落到**组的正文**上 → 放进这一组，**接尾**。
3. 落到**平铺区 / 放回正文**上 → 字段**移出所有组**；分组**回到顶层**。
4. 拖的是**分组**、落到另一组正文 → **嵌套**（服务端拒绝成环）。

---

## 三、模块化契约表（每个字段类型 / 每个分组都是可替换组件）

| 组件 | 注册表 | 契约（数据） | 实现（渲染） | 可拖 | 可接 | 落盘 |
| --- | --- | --- | --- | --- | --- | --- |
| 字段块 | `FIELD_CONTROLS[type]` | `FieldDef` | `components/fields/<type>/` | ✅ `BlockShell` 块头 | ✅ `BlockShell` 根（上/下缘） | `ext.layout` / `field-move` |
| 分组块 | 结构字段 `type='group'` | `{id,title,parent}` | `GroupShell` | ✅ 标题行 | ✅ 标题行（插位）+ 正文（放进/嵌套） | `ext.layout.panels` / `field-move` |
| 平铺区 | `FLAT_SECTION_ID` | 无（不属于任何组） | `GroupShell`（无标题行） | ❌ | ✅ | `field-move --to ""` |
| 控件 | `FIELD_CONTROLS` | `ControlProps` | 每类型一个目录 | — | — | 字段值（走「保存」） |

> 「可拖 / 可接」是**壳的能力**，不是字段类型的能力：`md`、`table`、`entrylist`、`grill` 的拖拽行为
> 与 `text` 完全一致，因为它们都只是「一个被壳包住的控件」。

---

## 四、拖拽关系矩阵（不同字段类型之间的关系）

| 拖起 ↓ / 落到 → | 同组另一块 | 另一组里的块 | 另一组正文 | 本组正文 | 平铺区 | 另一组标题行 | 另一组正文 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 标量（text/number/date/select/bool/secret/tags/month） | 换序 | 移入 + 插位 | 移入（接尾） | 挪到组尾 | 移出所有组 | — | — |
| 多行（textarea） | 换序 | 移入 + 插位 | 移入（接尾） | 挪到组尾 | 移出所有组 | — | — |
| 块类（md/table/entrylist/file） | 换序 | 移入 + 插位 | 移入（接尾） | 挪到组尾 | 移出所有组 | — | — |
| 复合类（grill/shortcut/source/debug） | 换序 | 移入 + 插位 | 移入（接尾） | 挪到组尾 | 移出所有组 | — | — |
| 分组本身 | — | — | — | — | 回到顶层 | 同父换序 / 移到该层插位 | 嵌套 |

---

## 五、落盘口径

- **同容器换序**（块 / 面板）：只改这一条的 `ext.layout`（防抖自动存），不碰字段值。
- **跨容器**（移入 / 移出 / 嵌套）：`POST /api/entries/:id/field-move {key, to, before}` ——
  与 CLI `nx-sk entry field-move --key --to --before` **同一条入口**（面板能做的 CLI 都能做）。
  服务端改这一条的组字段 `keys`（写时复制），并按 `before` 重算 `ext`（块落在拖到的位置）。
- 字段归属只住在**组字段的 `keys`**；版式与顺序只住在 `entries.ext`；两者不互相冒充。

---

## 六、怎么证明「真的模块化了」

见文末「验收表」——每一行都有可重复执行的命令与实测结果（单元测试 + 真 Chrome 的 Playwright）。

---

## 七、风险与对策

| 风险 | 对策 |
| --- | --- |
| 落点栈与网格引擎（react-grid-layout）两套坐标 | 网格只管**宽度与坐标**（`dragConfig.enabled=false`），落点只管**顺序与归属**；松手后按新顺序 `repackBlocks` 重铺 |
| 原生拖放在输入框里误触发 | 把手与元素分离：只有块头 / 组标题行 `draggable`，且起拖时挡掉按钮与输入 |
| 拖起那一拍重渲染把拖拽打断 | 载荷放 ref（同步读），渲染态另存 state；拖影用 `setDragImage` 指向一个游离 chip |
| 外部拖入（OS 文件）被引擎吞掉 | 引擎只在「有本板载荷」时 `preventDefault`；没有载荷一律放行给字段自己的落点 |
| 嵌套组在旧数据里存在但面板不认 | 面板的树由 `entryFields` + `groups[{id,title,parent}]` 推导（`shared/boardTree.ts`），不再只认顶层组 |
| 触屏 | 原生 HTML5 DnD 不支持触屏（pragmatic-drag-and-drop 同样如此）——边界写明，不假装支持 |
