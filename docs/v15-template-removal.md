# 条目模板删除（schema v15）

> 2026-12-06，任务 #86。**破坏性**：`template *` / `transfer *` 命令与模板页已删除。
> 本文给接手的人一份迁移口径与遗留清单；日常使用看 `README.md` / `docs/doc-mode.md`。

## 一、为什么删

用户裁决：条目模板只是初始化用的字段清单，条目本身已经自包含——
结构在 `entry_fields`（`kind/parent/sort`），值在 `field_data`。模板表是第二份真相，
让「新建条目」必须先选模板、让导出/导入按模板分包、让路由必须带模板 id。全部删掉后：

- 新建条目 = 空白，或 `entry add --from <现有条目>` 复制一份结构（不复制值）；
- 路由 = `#/entries?entry=<id>`（旧 `#/<模板>?entry=` 自动归一）；
- 字段结构只属于条目，改一条不影响其他条目。

## 二、v15 迁移做了什么

`src/core/db/migrations/v15-apply.ts`（`v15.sql` 只有注释，因为转换必须先读模板表）：

1. 读 `templates` / `template_fields`；
2. 每个**非空白**模板转成一个条目：
   - **优先复用 v7 时代为它建的同名 folder 条目**（旧条目都挂在这个 folder 下，直接
     把模板结构写进去，不再造第二条同名条目）；没有 folder 时才新建，
     id = `e_tpl_<模板 id>`（冲突时加 `_2`…），标题与已有条目重名时加「（模板）」后缀；
   - title / description / tags / created_at / updated_at 原样带过来；
   - `entry_fields` 逐行复制 `key/label/type/hint/spec/fill/kind/parent/sort`；
   - **不写 `field_data`**：转换出的条目值是空的；
   - 缺 `source` 的补一行内置「原始资料」；
3. 除「被复用的 v7 folder 条目」会补上模板说明 / tag / 排序与结构外，其他已有条目一行不动；
4. 删除 `attachments` 里 `kind='section'` / `target_kind='section'` 的内部指针；
5. 删除设置键 `defaultTemplate / navGroups / navHidden / navOrder`；
6. `DROP TABLE template_fields; DROP TABLE templates;`
   `ALTER TABLE entries DROP COLUMN template_id;`
   `ALTER TABLE entry_fields DROP COLUMN template_field_id;`
7. 断言：转换数量、转换条目的结构行数、表/列已消失；失败整个迁移回滚。

`bootstrap` 在升级前会照例在 `migrate/<时间>-pre-v14-to-v15.db` 留一份库快照。

## 三、迁移后怎么用

```bash
# 空白条目
nx-sk entry add --title 新条目 --view-mode doc

# 从现有条目复制结构（只抄结构，不抄值）
nx-sk entry add --from 某条目 --title 新条目 --view-mode card

# 给某条条目加一个块/字段
nx-sk entry block-add <条目> --key body --type md --label 正文
```

## 四、已删除 / 需要重写的能力

- `template list/tree/get/dump/add/update/sync/reorder/remove/remove-many`
- `entry save-as-template`、面板「存为模板」、模板页、新建时的模板选择器
- `transfer export/import/bundle-export/bundle-import/import-new` 与整块 `modules/transfer`
- 一批（约 35 个）依赖模板模块/种子模板的旧单测（覆盖缺口：附件中心、表格/清单细节、
  资源 locator、历史、DB 历史迁移等；核心路径由 `smoke.mjs`、`db-v15.test.mjs`、
  `clone-entry.test.mjs`、`credentials-v15.test.mjs`、四套 web 测试兜底）

## 五、遗留（下一轮优先）

0. **已知边界**：v7 folder 没有持久标记，v15 只能按「root + `template_id='__blank__'` +
   标题完全等于模板标题」认它。若用户恰好手工建过同名 root 空白条目，它可能被当作
   folder 复用（结构会被写入）。概率低；下一轮可在 v7 迁移里补一个显式标记。
   另一条：旧 `store.json` 导入只按「条目引用过的模板」恢复结构，没有任何条目的模板
   不会变成新条目（DB v15 迁移会把它们全部转出来，两条备份路径行为不完全一致）。

1. **恢复被删能力的测试覆盖**：附件引用、表格/清单、资源 locator、历史时间线。
2. **导出/导入**若仍需要：设计 entry-first 的包格式（不再按模板分包）。
3. 文档站/内置 skill 的其他历史教程仍可能提到 `template *`；以 `--help` 为准。
4. `docs/block-tree.md` / `docs/field-architecture.md` 里「模板」段落是历史形状，已加顶部注记。