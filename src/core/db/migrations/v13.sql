-- v13（2026-12-04，任务 #80）：条目模板字典也换成**结构树**。
--
-- 与 v12（entry_fields）同一套形状：归属是孩子自己的 `parent`，顺序沿用已有的 `sort` 列，
-- `kind='container'` 的行没有值、`spec` 里放 props（layout/title/collapsed/ratios）。
--
-- 为什么要迁：模板是「新建条目的种子」。条目侧已经是树，模板却还是
-- `type='group'` + `keys` 的扁平声明——两套形状让「模板 → 条目」的实例化必须再折一次，
-- 也让 group 这个类型永远退不掉。
--
-- 回填（v13-apply.ts）：group 行 → container；它的 keys 成员 → parent=group；
-- 旧的合成容器（sourceGroup / root+「未分组」）解散；sort 按树序（DFS）收紧。
-- `sort` 列本来就存在（字段字典顺序），这里只是把它改成「兄弟间顺序」。
ALTER TABLE template_fields ADD COLUMN kind TEXT NOT NULL DEFAULT 'field';
ALTER TABLE template_fields ADD COLUMN parent TEXT;
CREATE INDEX IF NOT EXISTS ix_template_fields_tree ON template_fields (template_id, parent, sort);
