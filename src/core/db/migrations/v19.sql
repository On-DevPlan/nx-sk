-- v19（2026-12-31，任务 #87）：画布视图——放宽 entries.view_mode 的 CHECK，允许 canvas。
--
-- 背景：v14 给 entries.view_mode 加了 CHECK (view_mode IN ('card','doc'))。
-- SQLite 不允许 ALTER 一个 CHECK 约束，要改枚举只能**重建表**（v4 去掉字段类型 CHECK
-- 用的就是同一套姿势：建新表 → 整表搬运 → 删旧表 → 改名 → 补索引）。
--
-- 为什么不干脆像 v4 那样把 CHECK 整个删掉：view_mode 只有三个取值，且非法值没有任何
-- 业务含义（写入口已按 card/doc/canvas 三选一收窄），保留 CHECK 能在库层挡住脏写。
--
-- 数据搬运全在 v19-apply.ts（纯 SQL 表达不了这个顺序）：
--   entries 被 entry_fields 外键引用（ON DELETE CASCADE），entry_fields 又被
--   field_data / entry_attach 引用——DROP TABLE entries 会**级联清空**这三张表，
--   所以必须先把它们的行捕获下来，重建后逐行原样放回（id / value / 时间戳一字不改）。
CREATE TABLE entries_new (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL DEFAULT '',
  tags        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  created_at  TEXT,
  updated_at  TEXT,
  description TEXT NOT NULL DEFAULT '',
  ext         TEXT NOT NULL DEFAULT '',
  view_mode   TEXT NOT NULL DEFAULT 'card' CHECK (view_mode IN ('card', 'doc', 'canvas'))
);
