-- v17（2026-12-26，任务 #180）：内置「长键值对」区域 field_data_long。
--
-- 定位：像附件库（files）一样的系统内置实体，但数据住在 DB 内（不放磁盘目录）：
--   · 一条记录 = 一个长值（value，TEXT，可为 JSON 或纯文本）+ 该类型自己的附加元信息（ext，JSON）；
--   · field_data_id 把记录归到某个字段值行（一个字段值可对应多条，如 html-hub 一张入口卡片一条），
--     操作时可按它分批/分页取；独立使用的记录可为空串；
--   · 不做版本管理：更新即覆盖；需要历史的字段（如 html-hub 的 style.history）自己管。
CREATE TABLE IF NOT EXISTS field_data_long (
  id            TEXT PRIMARY KEY,
  field_data_id TEXT NOT NULL DEFAULT '',
  value         TEXT NOT NULL DEFAULT '',
  ext           TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(ext)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_field_data_long_owner ON field_data_long (field_data_id);
