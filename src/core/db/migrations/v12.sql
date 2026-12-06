-- v12（2026-12-04，任务 #76）：条目结构从「group 字段的 keys 引用」换成**结构树**。
--
-- 模型（见 docs/block-tree.md）：
--   · 每一行自带归属（`parent`）与顺序（`sort`）——不再由父组的 spec.keys 与
--     entries.ext.order 各记一遍，读侧也不必再反向推导 parentOf / 断环 / 认孤儿；
--   · `kind` 区分两种行：field（有值）与 container（无值，props 带 layout/title/collapsed/ratios）；
--   · 根（parent IS NULL）的子节点就是正文，「平铺区」这层概念消失。
--
-- 三列都是**可空/带默认**的增量列，不重建表：
--   · 容器行沿用 type='group'（本步保留读兼容，第 3 步删掉 group 类型时再清）；
--   · 容器的 props 仍住在 spec（JSON），与字段的 spec 同一列——只是解读方式不同；
--   · position 保留为「旧的全局序」镜像，新读写以 sort 为准。
--
-- 回填（把旧的三份事实折成一份）在 v12-apply.ts；DDL 只加列与索引。
ALTER TABLE entry_fields ADD COLUMN kind TEXT NOT NULL DEFAULT 'field';
ALTER TABLE entry_fields ADD COLUMN parent TEXT;
ALTER TABLE entry_fields ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ix_entry_fields_tree ON entry_fields (entry_id, parent, sort);
