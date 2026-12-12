#!/usr/bin/env node
// 字段身份 v16 的**独立迁移脚本**（任务 #98）。
//
// 为什么单独有它：正常的版本升级在 bootstrap 里自动跑（打开库 → 看到 schema_version 落后 →
// 逐边升级）。这个脚本给两种情况用：
//   · 想在**正式启动之前**把库升到 v16（例如先在一份拷贝上验证、再动生产库）；
//   · 库被某个旧进程/旧版本先开过、需要手工补这一步。
//
// 与自动升级**共用同一份 applyV16**（src/core/db/migrations/v16-apply.ts），不会有两套逻辑。
// 事务内执行：失败整步回滚，库停在升级前的可用状态；升级前先留一份库快照到 migrate/。
//
// 用法：
//   node scripts/migrate-field-identity.mjs [--db <库路径>] [--dry-run]
//     --db <路径>   要迁移的库（缺省 = 当前 NX_SK_HOME 下的 nxsk.db）
//     --dry-run     只打印会改多少行 / 映射示例，**不落盘**（内部真跑一遍再回滚）
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openRaw } from '../src/core/db/driver.ts';
import { dbFile, migrationDir } from '../src/core/paths.ts';
import { getMeta, schemaVersion, setMeta, setUserVersion } from '../src/core/db/migrator.ts';
import { applyV16 } from '../src/core/db/migrations/v16-apply.ts';
import { CURRENT_SCHEMA_VERSION } from '../src/core/db/version.ts';
import { stamp } from '../src/core/ids.ts';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const dbArg = (() => {
  const i = argv.indexOf('--db');
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
})();
const dbPath = dbArg || dbFile();

if (!existsSync(dbPath)) {
  process.stderr.write(`找不到库文件：${dbPath}\n`);
  process.exit(1);
}

const db = openRaw(dbPath);
try {
  if (!getMeta(db, 'store_kind')) {
    process.stderr.write(`这不是 nx-sk 的库（缺 meta.store_kind）：${dbPath}\n`);
    process.exit(1);
  }
  const v = schemaVersion(db);
  process.stdout.write(`库：${dbPath}\n当前 schema_version = ${v}（目标 ${CURRENT_SCHEMA_VERSION}）\n`);
  if (v > CURRENT_SCHEMA_VERSION) {
    process.stderr.write(`库比程序新（${v} > ${CURRENT_SCHEMA_VERSION}），拒绝降级写。\n`);
    process.exit(1);
  }
  if (v >= 16) {
    process.stdout.write('已经是 v16（字段身份收敛），无需迁移。\n');
    process.exit(0);
  }
  if (v < 15) {
    process.stderr.write(`这个脚本只补 v15 → v16；当前是 v${v}，请用正常启动（bootstrap）逐级升级。\n`);
    process.exit(1);
  }
  // 「数据已迁移、版本没推进」的中间态（例如旧版本脚本先跑过）：hint 列已没了但版本还是 15。
  // applyV16 对已哈希的 key 是幂等的，这里会重跑一遍并补上 schema_version，不丢值。
  const hintGone = !db.all('PRAGMA table_info(entry_fields)').some((r) => String(r.name) === 'hint');
  if (hintGone) {
    process.stdout.write('检测到 hint 列已删（数据迁移跑过、版本没推进）——将幂等重跑并补 schema_version。\n');
  }

  // 升级前快照（dry-run 不写快照：它不动库）。
  if (!dryRun) {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const dir = migrationDir();
      mkdirSync(dir, { recursive: true });
      const to = join(dir, `${stamp()}-pre-v15-to-v16.db`);
      copyFileSync(db.path, to);
      process.stdout.write(`已留快照：${to}\n`);
    } catch (e) {
      process.stderr.write(`快照失败（继续迁移，事务回滚仍是主防线）：${e?.message || e}\n`);
    }
  }

  // dry-run = 真跑一遍再回滚：这是最忠实的「将改什么」——不另写一份预演逻辑。
  db.exec('BEGIN IMMEDIATE');
  try {
    applyV16(db);
    if (dryRun) {
      const row = db.get("SELECT value FROM meta WHERE key = 'migrate_v16'");
      const counts = row ? JSON.parse(String(row.value)) : {};
      db.exec('ROLLBACK');
      process.stdout.write(`试运行（已回滚，未落盘）：\n${JSON.stringify(counts, null, 2)}\n`);
      process.exit(0);
    }
    // 关键：把 schema_version 一并推进——否则数据已迁移、版本还停在 15，
    // 下次 bootstrap 会再跑一遍 v16（对已是哈希的 key 幂等，但不该依赖幂等兜底）。
    setMeta(db, 'schema_version', '16');
    setUserVersion(db, 16);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  }
  const row = db.get("SELECT value FROM meta WHERE key = 'migrate_v16'");
  const counts = row ? JSON.parse(String(row.value)) : {};
  process.stdout.write(`迁移完成：\n${JSON.stringify(counts, null, 2)}\n`);
} finally {
  db.close();
}
