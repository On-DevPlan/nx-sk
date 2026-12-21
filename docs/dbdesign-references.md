# 可视化 DB 设计：开源参考项目（任务 #134）

> 任务 #131 的 SOP 第一步是「先 clone 开源的这种画布项目和 DB 结构生成项目作为参考」。
> 两个参考仓库都已用 `nx-kv repo ref clone` 克隆到 `D:\a_other\nxkvrepo\`、登记为参考仓库、
> 绑定本仓库 `nx-sk` 并写了绑定描述（`nx-kv repo ref check` 通过）。

| 项目 | 远程 | 本地目录 | 为什么收它 |
| --- | --- | --- | --- |
| **drawDB** | `https://github.com/drawdb-io/drawdb` | `D:\a_other\nxkvrepo\drawdb` | 最接近截图：React 18 + Vite 的纯前端 ERD 画布，拖拽表卡片、自定义 SVG 关系线、网格吸附、平移缩放，MySQL/PostgreSQL 等 SQL 导入导出（`@dbml/core`）。 |
| **ChartDB** | `https://github.com/chartdb/chartdb` | `D:\a_other\nxkvrepo\chartdb` | 第二视角：React Flow 画布（`reactflow`）+ 通过一条元数据 SQL 导入现有库、导出 PNG/SVG/SQL。适合对照「连线/缩放/表卡片」与导出路径。 |

## 读了什么、可借鉴什么

**drawDB**（`HEAD a72a92d`）：

- `src/components/EditorCanvas/Canvas.jsx`（1137 行）：画布主体。网格吸附在
  `Math.round(x / gridSize) * gridSize`（:416），平移按 `transform.zoom` 反算屏幕坐标（:437），
  滚轮缩放按 1.05 倍率步进（:910），表格拖动与框选/区域都在同一文件。
- `src/components/EditorCanvas/Table.jsx`（706 行）：表卡片本体（表头 + 列行 + 类型/键标记），
  对应 nx-sk 画布里的 `.dbd-table`；其列编辑交互可参考，但**不照搬数据模型**。
- `@dnd-kit/core` + `sortable`：列排序；`elkjs` / `@dagrejs/dagre`：自动布局。
- SQL 导入导出走 `@dbml/core` 与 `@drawdb/node-sql-parser`；nx-sk 目前用自己写的纯函数
  DDL 导出（`src/shared/fields/dbdesign/index.ts`），两者思路可对照。

**ChartDB**（`HEAD ee95448`）：

- `src/pages/editor-page/canvas/canvas.tsx` 与 `src/context/canvas-context/`：
  React Flow 的节点/边模型，连线由关系节点显式创建——对照 nx-sk「关系由列上的 `ref` 派生」
  的取舍：少一份要对齐的边数据，但复杂连线样式要自己画。
- `src/dialogs/import-diagram-dialog/` / `export-diagram-dialog/`：SQL → 图 / 图 → SQL 的
  出入口，与 nx-sk 的 `dbdesign set/export` 是同一类边界。

## 结论

两个参考都已落盘且不改动 nx-sk 自身实现：nx-sk 的画布保留「值即真相、坐标写在值里、
关系由 `ref` 派生、评论与图同一份值」的设计；参考项目只在需要扩展交互（自动布局、
列拖拽排序、SQL 反向导入）时读代码，不把它们的数据模型搬过来。

查看方式与绑定描述：

```bash
nx-kv repo ref of nx-sk                       # 看本仓库直接绑定的参考仓库
nx-kv repo ref note drawdb --repo nx-sk       # 读/改绑定描述
nx-kv repo ref note chartdb --repo nx-sk
nx-kv repo ref check                           # 完整性检查
```
