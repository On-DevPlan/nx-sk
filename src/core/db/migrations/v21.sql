-- v21（2027-01-02，任务 #99）：命名空间从「唯一归属」改成「多空间成员」。
--
-- v20 的形状是 `entries.namespace_id` 单列归属——一条条目**恰好**属于一个空间。
-- 任务 #99 的口径变了：命名空间不是归属，是**分类标签**——条目是固有资产，
-- 同一条条目可以同时属于多个命名空间（「默认空间收纳所有条目」是全集视图，
-- 不是「没人要的篮子」）。
--
-- 于是归属关系从「单列」升级为「多对多成员关系」：
--   entry_namespaces (entry_id, namespace_id)
--     一行 = 一个条目在一个自定义空间里的成员身份；带外键 + 主键 + 反查索引。
--     删空间 → CASCADE 清掉它的成员行，**条目本身不受影响**（条目仍在默认空间可见）。
--     删条目 → CASCADE 清掉它的全部成员行，不留孤儿成员行。
--
-- 默认空间（ns_default）是**隐式全集**：每个条目天然在默认空间，不需要（也不应该）
-- 在联接表里存 ns_default 行——那样「默认空间 = 全部条目」就变成了要靠写入侧
-- 维持的巧合，而不是读侧的口径。默认空间因此没有成员行可删：它收的是全集。
--
-- 老库的单列归属在 v21-apply.ts 里搬进联接表（只搬非默认的：默认空间是隐式全集，
-- 老库里 namespace_id='ns_default' 的条目本来就在默认空间），搬完 DROP COLUMN——
-- 归属从此只有一个事实源，不留「可独立写入的第二份」。
CREATE TABLE IF NOT EXISTS entry_namespaces (
  entry_id     TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  namespace_id TEXT NOT NULL REFERENCES namespaces(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, namespace_id)
);

-- 反查：列一个空间的成员时要按 namespace_id 过滤（管理空间弹窗、空间计数）。
CREATE INDEX IF NOT EXISTS ix_entry_namespaces_ns ON entry_namespaces (namespace_id);
