# 字段身份 v16：哈希 key + 名称 + 评论

> 任务 #98（2026-12-12）。一句话：**一个字段只有两样东西——系统生成的哈希 key，
> 和用户起的名称**；原来的「显示名 label / 字段 key / 描述 hint」三轨全部退役。

## 为什么改

「添加扩展字段」弹窗里同时要填 `key`（英文字母开头）和 `标签`（缺省同 key），
字段详情里又并列显示「显示名」和「字段 key」——同一个东西起了三个名字，
用户看不出差别，存储里也确实是三份会漂移的数据（`entry_fields.key` / `label` / `hint`，
外加 `spec` 里又各存一份）。

## 数据模型

`entry_fields` 一行 = 一个字段：

| 列 | 含义 |
| --- | --- |
| `id` | 行 id（迁移时**一字不改**；值 / 历史 / 引用都挂在它上面） |
| `key` | **系统生成的哈希**（`f_<sha1(entry_id:旧key)[0:16]>`），跨条目唯一；用户不定义、不改。容器行的 key 只是结构标识（`g1` / `col1`），不哈希 |
| `label` | **用户起的名称**（这一格是什么意思）；可重名，重名时按名称定位会报歧义。列名沿用 `label`，语义就是「名称」 |
| `type` / `kind` / `parent` / `sort` / `fill` | 结构与行为 |
| `spec` | **只放类型配置**（options / columns / fields / maxRows / sensitive …）；`key` / `label` 随行同步一份，不重复放 `hint` |
| `meta` | 行级附加：`detached` / `origin` / **`comments`（评论数组）** |

- 容器行（`kind='container'`）同样有 `key` + 名称（名称即小节标题，落在 `props.title` / `label`）。
- 内置「原始资料」袋的 key 是一个固定哈希常量（`SOURCE_FIELD.key = f_f468dff5ba349688`），不参与用户命名。
- `hint` 列**删除**；`hint` 的内容迁进 `meta.comments[0]`，不丢。`label` 列保留（它就是名称）。

## 评论（原 hint）

`meta.comments: Array<{ id, text, at? }>`。文档视图里在每个块下方以 Notion 批注的形态展示，
可以就地追加；卡片视图不展示（保持克制）。CLI：`entry comment add / list`。

## 文档视图

文档模式下**不显示字段名称**，只显示值（正文类字段本来就是正文；标量字段也不再是
「名称 + 值」两列，而是直接渲染值）。字段名称只在卡片视图、字段详情、块菜单里出现。

## 迁移（schema v16）

1. 每行 `label = label || key`（名称就是 label；空 label 兜回旧 key，别丢名字）；
2. 字段行 `key` 改成 `f_<sha1(entry_id:旧key)[0:16]>`（内置 source 用固定常量；**容器行不改 key**——它只是结构标识）；
3. 同一 entry 内 `parent` 跟着旧 key → 新 key 重映射；
4. `spec` 重写：`key` 用新值、`label` 用名称，删掉 `hint` / `group`；
5. `hint` 非空 → `meta.comments = [{ id, text: hint }]`；
6. 值里的引用跟着改：source 的 `mapped` 数组、debug 的
   `nx-sk://field/<entryId>/<旧key>` 定位符；
7. `DROP COLUMN hint`（`label` 列保留 = 名称列）。

脚本：`scripts/migrate-field-identity.mjs [--db <路径>] [--dry-run]`，与迁移共用同一份
`applyV16`，事务内执行；`--dry-run` 只打印将改多少行、映射示例，不落盘。
