-- v14（2026-12-06，任务 #86）：条目的**呈现方式**落列。
--
-- card = 现有的卡片/块版式（正文按结构树渲染成带标题的块）；
-- doc  = 整页文档式（一个条目 = 一篇文档：不显示字段名/key，块之间无边框，
--        左侧 hover 才有拖动把手，Enter/加号在下方续块）。
--
-- 为什么是列而不是 entries.ext：ext 在 v12 已明确退役（layout/order 不再有第二份真相），
-- 读者只剩「这一条怎么显示」这一个稳定属性，直接落列最省歧义，也方便 SQL 过滤。
-- 旧条目默认 card，行为零变化。
ALTER TABLE entries ADD COLUMN view_mode TEXT NOT NULL DEFAULT 'card'
  CHECK (view_mode IN ('card', 'doc'));