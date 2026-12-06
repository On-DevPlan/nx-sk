// 一次性 store.json → SQLite 导入（用户原话：**如果没有版本号就迁移 json**——
// 有 version 没 version 都接受，一律过 normalize 升到当前形状）。
//
// ── 三条不可动摇的原则（照抄 nx-kv import-json.js 的纪律）────────────
//
// 1. **全在一个事务里**。任何一步失败 → ROLLBACK → store.json 一字节不动。
//    半成品库比没有库更糟：它会看起来能用。
// 2. **成功后改名留证**（`store.json.imported-<ts>`，不删除）——沿用 corrupt
//    留证纪律：① 让「再导入一次」物理上不可能；② 用户能自己 diff；
//    ③ 一旦发现漏迁还有据可查。改名在事务提交**之后**由 bootstrap 执行
//    （rename 不是事务的一部分，放事务里会出现「库回滚了、文件挪走了」的半套现场）；
//    崩溃窗口由 meta.imported_from_json_at 挡住重复导入。
// 3. **运行时不做旧结构兼容**：v1→v2、v2→v3 的字段搬迁只在这里发生
//    （normalize 的 _migration 路径），落库后 version 恒为当前。
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { emptyStore, legacyTemplateFields, normalize, STORE_VERSION, type Store } from '../store-shape.ts';
import { nowIso, stamp } from '../ids.ts';
import { setMeta } from './migrator.ts';
import { writeStore, type StructureSeed } from './repo.ts';
import type { Conn } from './driver.ts';

export interface ImportOutcome {
  action: 'imported' | 'seeded' | 'corrupt-seeded';
  /** 损坏文件被挪走的记录（沿用 corruptNote 展示路径）。 */
  corrupt?: { from: string; to: string; error: string } | null;
  /** 数据迁移记录（旧版本 JSON 才有；形状与旧版 migrationNote 一致）。 */
  migration?: Record<string, unknown> | null;
  /** 待改名的 store.json（action='imported' 时有值，由 bootstrap 在提交后改名）。 */
  renameFrom?: string | null;
  /** 原始 JSON 里的版本号（迁移记录用）。 */
  fromVersion?: number;
  /** normalize 产出的迁移明细（迁移记录用）。 */
  migrationDetail?: Record<string, unknown> | null;
}

/** 改名不覆盖：目标已存在（同一秒跑过一次的极端情况）就补序号。 */
export function renameLeavingEvidence(from: string, basePrefix: string): string {
  let to = `${basePrefix}-${stamp()}`;
  for (let n = 2; existsSync(to) && n < 100; n++) to = `${basePrefix}-${stamp()}-${n}`;
  renameSync(from, to);
  return to;
}

/**
 * 导入或播种（**必须在事务内调用**；改名见 renameFrom）。
 *
 * @param conn 已建好 schema 的连接
 * @param jsonPath store.json 路径（null = 没有旧数据，直接播种）
 */
export function importOrSeed(conn: Conn, jsonPath: string | null): ImportOutcome {
  if (!jsonPath) {
    writeStore(conn, emptyStore(true));
    return { action: 'seeded' };
  }
  let rawText: string;
  try {
    rawText = readFileSync(jsonPath, 'utf8');
  } catch {
    // 读不到（权限等）：不猜，按「没有旧数据」播种；文件留在原地。
    writeStore(conn, emptyStore(true));
    return { action: 'seeded' };
  }

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    // 解析失败**降级为播种**（工具不该启动即崩），但先把损坏文件挪走留一份——
    // 直接当没有数据的话，下一次写入就把用户的旧文件永久覆盖了。
    // corrupt 改名放事务内是安全的：挪走只会让下次启动少一份可导入数据（播种），
    // 而证据文件本身已经落定，不存在「库回滚、数据消失」。
    const to = `${jsonPath}.corrupt-${stamp()}.json`;
    try { renameSync(jsonPath, to); } catch { /* 尽力 */ }
    writeStore(conn, emptyStore(true));
    return {
      action: 'corrupt-seeded',
      corrupt: { from: jsonPath, to, error: String(e && (e as Error).message) },
    };
  }

  // 有 version 没 version 都接受：normalize 认 `version || 1`，旧形状过迁移函数。
  const oldVersion = Number((parsed as { version?: number } | null)?.version || 1);
  const store: Store = normalize(parsed);

  // v15：模板概念已退役。旧 JSON 里的 templates 在导入时一次性折成每个条目的结构行
  // （字段定义原样、值仍来自 entries.values；不复制任何默认值）。
  const structures = legacyStructures(parsed, store.entries);
  // 0.42：分组已经是字段（normalize 会把旧 JSON 的 groups[] 折成 group 字段），
  // 「声明过 vs 自愈出来」这个区分随旧结构一起退役——没有 declaredHint 了。
  writeStore(conn, store, { structures });
  setMeta(conn, 'imported_from_json_at', nowIso());

  return {
    action: 'imported',
    renameFrom: jsonPath,
    fromVersion: oldVersion,
    migrationDetail: null,
    migration: oldVersion < STORE_VERSION ? { from: oldVersion, to: STORE_VERSION } : null,
  };
}

/**
 * 旧 JSON 的模板 → 每个条目的结构行。
 *
 * 入参 entries 是 normalize 之后的条目（已丢掉 template 关联），所以原模板 id 从
 * **原始 JSON 的 entries 数组**按 id 对齐取。找不到模板 / 模板是 blank 的条目不进
 * structures——writeStore 会给它补一个内置「原始资料」行。
 */
function legacyStructures(raw: unknown, entries: Array<{ id: string }>): Map<string, StructureSeed[]> {
  const out = new Map<string, StructureSeed[]>();
  const templateOf = new Map<string, string>();
  const rawEntries = (raw as { entries?: unknown } | null)?.entries;
  if (Array.isArray(rawEntries)) {
    for (const e of rawEntries) {
      if (!e || typeof e !== 'object') continue;
      const rec = e as { id?: unknown; template?: unknown; section?: unknown };
      if (rec.id == null) continue;
      templateOf.set(String(rec.id), String(rec.template ?? rec.section ?? ''));
    }
  }
  const dicts = new Map(legacyTemplateFields(raw).map((t) => [t.id, t]));
  for (const entry of entries) {
    const templateId = templateOf.get(entry.id) || '';
    const dict = dicts.get(templateId);
    if (!dict || dict.blank) continue;
    const rows: StructureSeed[] = dict.fields.map((f, index) => {
      const def = f as Record<string, unknown>;
      const container = def.kind === 'container' || def.type === 'container' || def.type === 'group';
      const props = (def.props && typeof def.props === 'object' ? def.props : {}) as Record<string, unknown>;
      const label = container ? String(props.title ?? def.label ?? def.key) : String(def.label ?? def.key);
      const { kind: _k, parent: _p, sort: _s, props: _props, ...plain } = def;
      return {
        key: String(def.key),
        label,
        type: container ? 'container' : String(def.type || 'text'),
        hint: String(def.hint ?? ''),
        spec: container ? props : plain,
        fill: container ? null : (['normal', 'optional', 'avoid'].includes(String(def.fill)) ? String(def.fill) : null),
        kind: container ? 'container' : 'field',
        parent: def.parent == null ? null : String(def.parent),
        sort: Number.isFinite(Number(def.sort)) ? Number(def.sort) : index,
      };
    });
    if (rows.length) out.set(entry.id, rows);
  }
  return out;
}

