-- v20（2027-01-02，任务 #96）：namespace（条目命名空间）——条目分类存放与快速查询。
--
-- 参照 nx-kv 的命名空间理念：namespace 是**条目的归属**，不是字段、不是标签、也不是纯前端
-- 显示态——每条条目恰好属于一个命名空间，老条目在迁移时统一归入默认空间「默认」。
-- 这样任何新建/编辑/导入入口都不会制造「无空间」条目，删除空间时把它的条目迁回默认空间，
-- 库里不可能出现孤儿条目。
--
-- 两张表：
--   namespaces (id, name, builtin, sort, created_at, updated_at)
--     builtin=1 的是默认空间（不可重命名 / 不可删除），其余用户可增删改。
--   entries.namespace_id NOT NULL REFERENCES namespaces(id)
--     归属唯一；SQLite 不允许 ADD COLUMN 直接带非 NULL 默认值的 REFERENCES 列，
--     所以分三步：先加可空列 → UPDATE 回填默认空间 → 借助 v20-apply.ts 重建表带上外键约束。
CREATE TABLE IF NOT EXISTS namespaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  builtin     INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0, 1)),
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT,
  updated_at  TEXT
);

INSERT INTO namespaces (id, name, builtin, sort, created_at, updated_at)
VALUES ('ns_default', '默认', 1, 0, NULL, NULL)
  ON CONFLICT(id) DO NOTHING;

-- entries 加列/回填放 v20-apply.ts：ALTER TABLE 没有 IF NOT EXISTS，重跑（版本回退后
-- 再迁移，参照 tests/web-hub-repair.mjs 的存量形状）必须先用 PRAGMA table_info 探列。
