-- v18（2026-12-26，任务 #182）：数据修复迁移，无 DDL 变更。
--
-- v17 之后，老版本进程 / 缓存旧前端会把已紧凑的 html-hub 字段值按 v17 前的形状回写
-- （演示丢了 `data` 链接、风格只剩空 slots），真实内容还留在归属的卡片级 long-data 里。
-- 修复在 applyV18 里完成：重跑 compactHtmlHubValue，按演示名认领归属下同名的卡片级
-- long-data，把 data / sig / historyCount 补回字段值（内容不丢、不新建空行）。
-- 本文件只占位，不执行 DDL。
SELECT 1;
