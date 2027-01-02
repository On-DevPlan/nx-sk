// Store 对象 ↔ SQLite 行的映射（facade 的两条腿：读组装 / 写全量重写）。
//
// ── 写策略：单事务全量重写（DELETE + CASCADE + INSERT）────────────────
// 本地规模（几千条条目、几百个附件）下整表重写是微秒级，换来的是「store 对象就是
// 唯一真相、行是它的投影」这条不变量不可能被增量写的漏改打破。所有写都集中在
// writeStore 一处，将来要按表增量写只改这个函数。
//
// ── 乐观并发（rev）──────────────────────────────────────────────────
// meta.rev 是全局写计数：loadStore 记下 rev，saveStore 在写事务里校验
// 「当前 rev == 载入时 rev」，不等就抛 BLOCKED（提示重试）。
//
// ── 保真口径 ────────────────────────────────────────────────────────
// fields.spec / attachments.meta 存**整条记录**的 JSON（保真源），
// 标量列是查询与约束的镜像。
//
// ── schema v3 / v15：条目自带结构，无模板 ────────────────────────────
// 每个条目自带 entry_fields 行（结构）+ field_data 行（值）。全量重写时
// **存量条目的行原样恢复**；新条目只补一个内置「原始资料」行（或由调用方
// 通过 options.structures 显式给出的结构）。行 id 全部走 identity.ts 的确定性派生。
import { fileReferences, MIME_TYPES, type FileRecord } from '../attachments.ts';
import { nowIso } from '../ids.ts';
import { blocked } from '../errors.ts';
import { getMeta, setMeta, schemaVersion } from './migrator.ts';
import { CURRENT_SCHEMA_VERSION } from './version.ts';
import { StoreTooNewError } from './errors.ts';
import { tx } from './tx.ts';
import type { Conn, Row } from './driver.ts';
import type { Store, StoreEntry, EntryFieldView } from '../store-shape.ts';
import { STORE_VERSION, isDetachedField, isLegacyExtGroupRow, isRetiredFieldRow } from '../store-shape.ts';
import { entryFieldId, fieldDataId, newFieldKey } from './identity.ts';
import { cleanupOrphanHistory, recordFieldChanges, sameStoredValue, type FieldValueChange } from './history.ts';
import type { FieldDef } from '../../shared/fields/types.ts';
import { SOURCE_FIELD, sourceFieldMeta, isSourceKey } from '../fields/source/builtin.ts';
import { normalizeNamespaceIds } from '../../shared/model.ts';
import { compactHtmlHubValue } from '../hub-long.ts';
import { fullHubHistoryValue, hubKindOfField } from '../field-long.ts';

/** 读出来的「未过 normalize 的 json 形状」+ 当时的 rev + 条目自身结构行（v3）。 */
export interface LoadedRaw {
  raw: Store;
  rev: number;
  structures: Map<string, EntryFieldView[]>;
}

/** writeStore 可选的显式结构：条目 id → 结构行（新条目没有捕获行时用它物化）。 */
export interface StructureSeed {
  key: string;
  label?: string;
  type?: string;
  spec?: Record<string, unknown>;
  fill?: string | null;
  kind?: 'field' | 'container';
  parent?: string | null;
  sort?: number;
  /** v16：行级附加信息（评论数组等）；缺省 = 空对象。 */
  meta?: Record<string, unknown>;
}

const REV_KEY = 'rev';

/** 读 rev（没有当 0）。 */
export function getRev(db: Conn): number {
  return Number(getMeta(db, REV_KEY) || '0') || 0;
}

/** 写 rev（必须在事务内）。 */
export function setRev(db: Conn, rev: number, at: string = nowIso()): void {
  setMeta(db, REV_KEY, String(Math.trunc(rev)), at);
}

function parseJson(text: unknown, fallback: unknown): unknown {
  if (typeof text !== 'string' || !text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/** fields.fill / entry_fields.fill 的镜像取值：合法策略原样，其余归 NULL（= normal）。 */
function fillMirror(def: Record<string, unknown> | Row): string | null {
  const v = String((def as Record<string, unknown>).fill ?? '');
  return ['normal', 'optional', 'avoid'].includes(v) ? v : null;
}

/** 表在不在（联接表 entry_namespaces 是 v21 才有的，老库没有）。 */
function hasTable(db: Conn, name: string): boolean {
  return !!db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
}

/**
 * 读：SELECT 组装出 store.json 时代的形状（**不做旧版本兼容**——
 * 行是 normalize 之后写进去的，version 恒为 STORE_VERSION）。
 * 条目的 values 由 entry_fields × field_data 组装（缺数据行的键不出现）。
 */
export function readStore(db: Conn): LoadedRaw {
  const entryRows = db.all(
    `SELECT e.*, f.parent_id AS folder_parent, f.sort AS folder_sort
     FROM entries e LEFT JOIN folders f ON f.entry_id = e.id
     ORDER BY e.rowid`,
  );
  const fileRows = db.all("SELECT * FROM attachments WHERE kind = 'file' AND deleted_at IS NULL ORDER BY rowid");
  const settingRows = db.all('SELECT key, value FROM settings ORDER BY key');
  const nsRows = db.all('SELECT * FROM namespaces ORDER BY builtin DESC, sort, rowid');
  // v21：命名空间成员行（联接表）。默认空间是隐式全集——联接表里没有默认空间的行，
  // 「默认空间 = 全部条目」是读侧口径，不是写入侧的巧合。老库（v20 及更早）没有这张表。
  const memberRows = hasTable(db, 'entry_namespaces')
    ? db.all('SELECT entry_id, namespace_id FROM entry_namespaces ORDER BY namespace_id, entry_id')
    : [];
  const membersByEntry = new Map<string, string[]>();
  for (const r of memberRows) {
    const entryId = String(r.entry_id);
    const list = membersByEntry.get(entryId) || [];
    list.push(String(r.namespace_id));
    membersByEntry.set(entryId, list);
  }
  const efRows = db.all(
    `SELECT ef.*, fd.value AS data_value FROM entry_fields ef
     LEFT JOIN field_data fd ON fd.entry_field_id = ef.id
     ORDER BY ef.entry_id, ef.position, ef.key`,
  );

  // 任务 #129：v11 退役的 ext 系统字段（遗留的「条目扩展」/extGroup 容器）不进读出口。
  // 行与值仍留在库里（writeStore 捕获行时原样带回），只是任何入口都看不见它。
  const hiddenRowIds = new Set<string>();
  const rowSlot = (r: Row, key: unknown) => `${String(r.entry_id)}\u0000${String(key)}`;
  for (const r of efRows) {
    if (isRetiredFieldRow({ type: String(r.type) })) hiddenRowIds.add(String(r.id));
  }
  // 旧 extGroup 容器：只装退役 ext 字段时整块隐藏；若还挂着正常字段则保留，别把用户字段带没。
  const visibleParents = new Set<string>();
  for (const r of efRows) {
    if (hiddenRowIds.has(String(r.id))) continue;
    if (r.parent != null) visibleParents.add(rowSlot(r, r.parent));
  }
  for (const r of efRows) {
    if (hiddenRowIds.has(String(r.id))) continue;
    if (isLegacyExtGroupRow({ key: String(r.key), kind: String(r.kind), type: String(r.type) })
      && !visibleParents.has(rowSlot(r, r.key))) {
      hiddenRowIds.add(String(r.id));
    }
  }

  // 条目结构行（v3）：按 (entry_id, position, key) 排序读回，values 由数据行组装。
  const structures = new Map<string, EntryFieldView[]>();
  const valuesByEntry = new Map<string, Record<string, unknown>>();
  for (const r of efRows) {
    if (hiddenRowIds.has(String(r.id))) continue;
    const entryId = String(r.entry_id);
    const view: EntryFieldView = {
      id: String(r.id),
      key: String(r.key),
      label: String(r.label ?? ''),
      type: String(r.type),
      fill: r.fill == null ? null : String(r.fill),
      position: Number(r.position) || 0,
      spec: parseJson(r.spec, {}) as Record<string, unknown>,
      meta: parseJson(r.meta, {}) as Record<string, unknown>,
      // v12：结构树的三列。容器行沿用 type='group'（读兼容），kind 才是判据。
      kind: r.kind === 'container' ? 'container' : 'field',
      parent: r.parent == null ? null : String(r.parent),
      sort: Number(r.sort) || 0,
    };
    const list = structures.get(entryId) || [];
    list.push(view);
    structures.set(entryId, list);
    // 任务 #20：脱离行（meta.detached）的值**不再进 values**——读边界统一过滤；
    // 数据仍住在 field_data（writeStore 按捕获行原样保留），restore 即回。
    if (r.data_value != null && !isDetachedField(view)) {
      const values = valuesByEntry.get(entryId) || {};
      values[view.key] = parseJson(r.data_value, null);
      valuesByEntry.set(entryId, values);
    }
  }

  const entries = entryRows.map((e): StoreEntry => ({
    id: String(e.id),
    title: String(e.title ?? ''),
    // v10：一句话说明（desc）；旧库刚加列时全是空串。
    desc: String(e.description ?? ''),
    // v11：版式与排序（这一条怎么显示）；空串 = 从没用过自己的版式。
    ext: parseJson(e.ext, null),
    viewMode: e.view_mode === 'doc' ? 'doc' : e.view_mode === 'canvas' ? 'canvas' : 'card',
    namespaceIds: normalizeNamespaceIds(membersByEntry.get(String(e.id)) || []),
    tags: (parseJson(e.tags, []) as unknown[]).map(String),
    values: valuesByEntry.get(String(e.id)) || {},
    parent: e.folder_parent == null ? null : String(e.folder_parent),
    sort: Number(e.folder_sort) || 0,
    createdAt: e.created_at == null ? null : String(e.created_at),
    updatedAt: e.updated_at == null ? null : String(e.updated_at),
  }));

  const files = fileRows.map((f) => parseJson(f.meta, null) as FileRecord | null).filter((x): x is FileRecord => !!x);

  const settings: Record<string, unknown> = {};
  for (const row of settingRows) settings[String(row.key)] = parseJson(row.value, null);

  const namespaces = nsRows.map((n) => ({
    id: String(n.id),
    name: String(n.name ?? ''),
    builtin: Number(n.builtin) === 1,
    sort: Number(n.sort) || 0,
    createdAt: n.created_at == null ? null : String(n.created_at),
    updatedAt: n.updated_at == null ? null : String(n.updated_at),
  }));

  return {
    raw: { version: STORE_VERSION, settings: settings as unknown as Store['settings'], entries, files, namespaces },
    rev: getRev(db),
    structures,
  };
}

/** writeStore 的可选输入（导入器/播种只需要声明「要不要校验 rev」与显式结构）。 */
export interface WriteStoreOptions {
  /** 期望的 rev（乐观并发）；null/undefined = 不校验（首启导入、播种）。 */
  expectedRev?: number | null;
  /** 新条目没有捕获行时使用的显式结构（条目 id → 行）。 */
  structures?: Map<string, StructureSeed[]>;
}

/**
 * 写：单事务全量重写。
 *
 * @returns 新的 rev
 */
export function writeStore(db: Conn, store: Store, { expectedRev = null, structures: seeds }: WriteStoreOptions = {}): number {
  const at = nowIso();
  return tx((conn) => {
    // 写前版本闸：库比本程序新（别的新版本进程已经把库升过）时**绝不写**——
    // 旧进程内存里的结构/形状不认识新版本，硬写会把新版本的数据压坏（任务 #182 的教训：
    // 常驻的老 serve 进程在 v17 迁移后继续按旧形状回写 html-hub 字段值，洗掉了 data 链接）。
    const schema = schemaVersion(conn);
    if (schema > CURRENT_SCHEMA_VERSION) throw new StoreTooNewError(schema, CURRENT_SCHEMA_VERSION);
    const curRev = getRev(conn);
    if (expectedRev !== null && expectedRev !== undefined && curRev !== expectedRev) {
      throw blocked(
        `存储已被其它进程修改（本次基于 rev ${expectedRev}，当前 rev ${curRev}），请重试：重新读取后再提交`,
        { expectedRev, currentRev: curRev },
      );
    }

    // ── 1. 捕获要跨重写存活的东西 ──
    // 显式边（role ≠ inline）：全量重写只重算 inline；attach 是用户未来的显式挂载，
    // 删了就丢，先捞出来、父行还在就原样放回去。
    const explicitEntryEdges = conn.all(
      `SELECT ef.entry_id AS entry_id, ef.key AS field_key, ea.attachment_id, ea.role, ea.position, ea.note, ea.created_at
       FROM entry_attach ea JOIN entry_fields ef ON ef.id = ea.entry_field_id
       WHERE ea.role <> 'inline'`,
    );
    // 条目结构行 + 值：存量条目**原样恢复**（属性不回刷——写时复制的落点）。
    const capturedRows = conn.all(
      `SELECT ef.*, fd.value AS data_value, fd.created_at AS data_created_at, fd.updated_at AS data_updated_at
       FROM entry_fields ef LEFT JOIN field_data fd ON fd.entry_field_id = ef.id
       ORDER BY ef.entry_id, ef.position, ef.key`,
    );
    const capturedByEntry = new Map<string, Row[]>();
    for (const r of capturedRows) {
      const list = capturedByEntry.get(String(r.entry_id)) || [];
      list.push(r);
      capturedByEntry.set(String(r.entry_id), list);
    }
    // 任务 #27：字段值历史的 diff 基线——重建前把「旧值文本」按结构行 id 记下来。
    const oldValues = new Map<string, string>();
    for (const r of capturedRows) {
      if (r.data_value != null) oldValues.set(String(r.id), String(r.data_value));
    }
    // 内部指针（entry/field）：attachments 里**不被全量重写删除**的行，
    // 删除钩子只软删（见第 6 步）。
    const livePointers = conn.all(
      `SELECT id, kind, target_key FROM attachments WHERE kind IN ('entry','field') AND deleted_at IS NULL`,
    );

    // ── 2. 清空投影（CASCADE 带走 entry_fields/field_data/边表）──
    // file/url 资源行由 store.files 重建；内部指针行**不删**（它们是软删语义的对象）。
    conn.exec('DELETE FROM folders');
    conn.exec('DELETE FROM entries');
    conn.exec('DELETE FROM namespaces');
    conn.run('DELETE FROM attachments WHERE kind IN (\'file\', \'url\')');
    conn.exec('DELETE FROM settings');

    // ── 3. 行插入（数组顺序 = rowid 顺序 = 读回顺序）──
    const insNs = `INSERT INTO namespaces (id, name, builtin, sort, created_at, updated_at)
      VALUES (:id, :name, :builtin, :sort, :createdAt, :updatedAt)`;
    // v21：归属不再写在 entries 单列上——联接表 entry_namespaces 才是事实源。
    const insEntry = `INSERT INTO entries (id, title, description, ext, tags, view_mode, created_at, updated_at)
      VALUES (:id, :title, :desc, :ext, :tags, :viewMode, :createdAt, :updatedAt)`;
    const insFolder = `INSERT INTO folders (entry_id, parent_id, sort, created_at) VALUES (:entryId, :parentId, :sort, :at)`;
    // v21：命名空间成员行（条目 × 空间）。
    const insMember = `INSERT INTO entry_namespaces (entry_id, namespace_id) VALUES (:entryId, :namespaceId)`;
    const insSetting = 'INSERT INTO settings (key, value, updated_at) VALUES (:key, :value, :at)';

    const treeIds = new Set(store.entries.map((e) => e.id));
    // v21：联接表不存在的老库没有成员行可写（归属退化成「只在默认空间」）。
    const memberTable = hasTable(conn, 'entry_namespaces');
    const nsList = store.namespaces?.length ? store.namespaces : [{ id: 'ns_default', name: '默认', builtin: true, sort: 0, createdAt: null, updatedAt: null }];
    const validNs = new Set(nsList.map((n) => n.id));
    for (const n of nsList) {
      conn.run(insNs, {
        id: n.id, name: n.name, builtin: n.builtin ? 1 : 0, sort: Number(n.sort) || 0,
        createdAt: n.createdAt ?? null, updatedAt: n.updatedAt ?? null,
      });
    }
    for (const e of store.entries) {
      conn.run(insEntry, {
        id: e.id, title: e.title, desc: e.desc || '',
        // v11：ext 是 JSON 文档；null 原样存 'null'（= 没自定义过版式）
        ext: JSON.stringify(e.ext ?? null),
        tags: JSON.stringify(e.tags || []),
        viewMode: e.viewMode === 'doc' ? 'doc' : e.viewMode === 'canvas' ? 'canvas' : 'card',
        createdAt: e.createdAt ?? null, updatedAt: e.updatedAt ?? null,
      });
      // v21：成员行（默认空间是隐式全集，不落行；其余自定义空间逐个落行）。
      for (const nsId of e.namespaceIds || []) {
        if (!memberTable) break;
        if (nsId === 'ns_default' || !validNs.has(nsId)) continue;
        conn.run(insMember, { entryId: e.id, namespaceId: nsId });
      }
      const parent = e.parent && treeIds.has(e.parent) && e.parent !== e.id ? e.parent : null;
      conn.run(insFolder, { entryId: e.id, parentId: parent, sort: Number(e.sort) || 0, at });
    }
    for (const [k, v] of Object.entries(store.settings || {})) {
      conn.run(insSetting, { key: k, value: JSON.stringify(v === undefined ? null : v), at });
    }

    // ── 4. 条目结构物化 ──
    const insEntryField = `INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort)
      VALUES (:id, :entryId, :key, :label, :type, :spec, :fill, :position, :meta, :kind, :parent, :sort)`;
    const insFieldData = `INSERT INTO field_data (id, entry_field_id, value, created_at, updated_at)
      VALUES (:id, :entryFieldId, :value, :createdAt, :updatedAt)`;
    const structures = new Map<string, EntryFieldView[]>();
    // 任务 #27：本次写入后的值文本（按结构行 id）——写完与 oldValues diff。
    const newValues = new Map<string, string>();
    const typeByRowId = new Map<string, string>();

    for (const e of store.entries) {
      const captured = capturedByEntry.get(e.id) || [];
      const rows: EntryFieldView[] = [];
      const rowIdByKey = new Map<string, string>();
      const dataTimes = new Map<string, { created: string | null; updated: string | null }>();
      let position = 0;
      const sortCounters = new Map<string | null, number>();
      const takeSort = (parent: string | null): number => {
        const n = sortCounters.get(parent) ?? 0;
        sortCounters.set(parent, n + 1);
        return n;
      };
      const bumpSort = (parent: string | null, used: number): void => {
        const n = sortCounters.get(parent) ?? 0;
        if (used >= n) sortCounters.set(parent, used + 1);
      };

      const putRow = (
        id: string, key: string, label: string, type: string, spec: string,
        fill: string | null, meta: string,
        tree: { kind: 'field' | 'container'; parent: string | null; sort: number },
      ): void => {
        conn.run(insEntryField, {
          id, entryId: e.id, key, label, type, spec, fill, position, meta,
          kind: tree.kind, parent: tree.parent, sort: tree.sort,
        });
        rows.push({
          id, key, label, type, fill, position,
          spec: parseJson(spec, {}) as Record<string, unknown>,
          meta: parseJson(meta, {}) as Record<string, unknown>,
          kind: tree.kind, parent: tree.parent, sort: tree.sort,
        });
        rowIdByKey.set(key, id);
        bumpSort(tree.parent, tree.sort);
        position += 1;
      };

      // 任务 #20：脱离行（meta.detached）的键——values 里已经没有它，
      // 值必须由**捕获行**原样带回 field_data。
      const detachedKeys = new Set<string>();

      if (captured.length) {
        // 存量条目：原样恢复（属性不回刷；detached 的 meta 也原样）。
        for (const r of captured) {
          putRow(String(r.id), String(r.key), String(r.label ?? ''), String(r.type),
            String(r.spec ?? '{}'), r.fill == null ? null : String(r.fill), String(r.meta ?? '{}'),
            {
              kind: r.kind === 'container' ? 'container' : 'field',
              parent: r.parent == null ? null : String(r.parent),
              sort: Number(r.sort) || 0,
            });
          dataTimes.set(String(r.key), {
            created: r.data_created_at == null ? null : String(r.data_created_at),
            updated: r.data_updated_at == null ? null : String(r.data_updated_at),
          });
          // 任务 #20：脱离行（meta.detached）的值不再进 values，必须由捕获行原样带回；
          // 任务 #129：退役 ext 行读侧被隐藏，其字段值同样要从捕获行保真带回，别在重写时丢。
          if (isDetachedField({ meta: parseJson(r.meta, {}) as Record<string, unknown> })
            || isRetiredFieldRow({ type: String(r.type) })) {
            detachedKeys.add(String(r.key));
            if (r.data_value != null) {
              conn.run(insFieldData, {
                id: fieldDataId(String(r.id)), entryFieldId: String(r.id), value: String(r.data_value),
                createdAt: r.data_created_at == null ? (e.createdAt || at) : String(r.data_created_at),
                updatedAt: r.data_updated_at == null ? (e.updatedAt || at) : String(r.data_updated_at),
              });
              newValues.set(String(r.id), String(r.data_value));
            }
          }
        }
      } else {
        // 新条目：调用方给了显式结构就按它物化；否则只补一个内置「原始资料」行。
        const seed = seeds?.get(e.id);
        const list: StructureSeed[] = seed && seed.length ? seed : [{
          key: SOURCE_FIELD.key, spec: { ...SOURCE_FIELD }, kind: 'field',
          fill: SOURCE_FIELD.fill, type: SOURCE_FIELD.type, label: SOURCE_FIELD.label,
          meta: sourceFieldMeta(),
        }];
        list.forEach((node, i) => {
          const kind = node.kind === 'container' ? 'container' : 'field';
          const spec = node.spec ?? (kind === 'container'
            ? {}
            : { key: node.key, label: node.label ?? node.key, type: node.type ?? 'text' });
          putRow(entryFieldId(e.id, node.key), node.key,
            node.label ?? node.key, node.type ?? (kind === 'container' ? 'container' : 'text'),
            JSON.stringify(spec), node.fill ?? null, JSON.stringify(node.meta ?? {}),
            { kind, parent: node.parent ?? null, sort: node.sort ?? i });
        });
      }

      // values 里缺行的键：全部登记成**扩展字段**（meta.origin='extension'），
      // 落在根末尾。脱离行已在 rowIdByKey 里，天然跳过；再加显式判据防复活。
      for (const key of Object.keys(e.values || {})) {
        if (detachedKeys.has(key) || rowIdByKey.has(key)) continue;
        const spec = JSON.stringify({ key, label: key, type: 'text' });
        putRow(entryFieldId(e.id, key), key, key, 'text', spec, null,
          JSON.stringify({ origin: 'extension' }),
          { kind: 'field', parent: null, sort: takeSort(null) });
      }

      // 值逐键落 field_data（undefined 跳过；null 落 JSON 'null'）。
      // v17：html-hub 的值在落库前压成「卡片 / 风格元数据 + 演示级 long-data 链接」，长内容
      // （该演示下全部风格的 slots / 历史）搬进 field_data_long；只有链接的紧凑演示不覆盖其长记录。
      const typeByKey = new Map(rows.map((r) => [r.key, r.type]));
      for (const [key, value] of Object.entries(e.values || {})) {
        if (value === undefined || detachedKeys.has(key)) continue;
        const rowId = rowIdByKey.get(key);
        if (!rowId) continue;
        const times = dataTimes.get(key);
        const dataId = fieldDataId(rowId);
        const storedValue = typeByKey.get(key) === 'html-hub'
          ? compactHtmlHubValue(conn, { entryId: e.id, fieldKey: key, fieldDataId: dataId, value, at })
          : value;
        const text = JSON.stringify(storedValue);
        conn.run(insFieldData, {
          id: dataId, entryFieldId: rowId, value: text,
          createdAt: times?.created || e.createdAt || at,
          updatedAt: times?.updated || e.updatedAt || at,
        });
        newValues.set(rowId, text);
      }

      for (const r of rows) typeByRowId.set(r.id, r.type);
      structures.set(e.id, rows);
    }

    // ── 4.5 字段值历史（任务 #27）+ 孤儿 long-data 清理（v17）──
    conn.run("DELETE FROM field_data_long WHERE field_data_id <> '' AND field_data_id NOT IN (SELECT id FROM field_data)");
    cleanupOrphanHistory(conn);
    if (curRev > 0) {
      const changes: FieldValueChange[] = [];
      for (const [id, next] of newValues) {
        const prev = oldValues.get(id) ?? null;
        if (!sameStoredValue(prev, next)) changes.push({ entryFieldId: id, prev, next });
      }
      for (const [id, prev] of oldValues) {
        if (newValues.has(id)) continue;
        if (conn.get('SELECT 1 AS x FROM entry_fields WHERE id = :id', { id })) {
          changes.push({ entryFieldId: id, prev, next: null });
        }
      }
      // v17：hub 字段的 lite 值只有演示级 long-data 链接（demo.data）；字段历史要能恢复源码，
      // 所以额外把完整水合快照写进 historyValue（恢复时再 split 回 lite + 长行）。long-data 本身不做版本管理。
      for (const c of changes) {
        if (c.next === null || !hubKindOfField(typeByRowId.get(c.entryFieldId))) continue;
        let parsed: unknown = c.next;
        try { parsed = JSON.parse(c.next); } catch { /* 保留原文 */ }
        const full = fullHubHistoryValue(conn, parsed);
        if (full) c.historyValue = full;
      }
      if (changes.length) recordFieldChanges(conn, changes, { at });
    }

    // ── 5. 资源行 + inline 边 ──
    const insFile = `INSERT INTO attachments
      (id, kind, name, local_path, url, mime, size, hash, storage, target_kind, target_key, dedupe_key, meta, created_at, updated_at)
      VALUES (:id, 'file', :name, :localPath, '', :mime, :size, :hash, 'local', '', '', :dedupeKey, :meta, :createdAt, :updatedAt)`;
    for (const rec of store.files) {
      conn.run(insFile, {
        id: rec.id, name: rec.name, localPath: rec.rel,
        mime: MIME_TYPES[String(rec.ext || '').toLowerCase()] || '',
        size: Number(rec.bytes) || 0, hash: rec.sha256 || '',
        dedupeKey: rec.sha256 || '',
        meta: JSON.stringify(rec),
        createdAt: rec.createdAt || at, updatedAt: rec.updatedAt || at,
      });
    }
    const insEntryEdge = `INSERT INTO entry_attach (entry_field_id, attachment_id, role, position, note, created_at)
      VALUES (:entryFieldId, :attachmentId, 'inline', :position, '', :at)`;
    for (const rec of store.files) {
      const refs = fileReferences(store, rec, structures);
      refs.forEach((r, i) => {
        const rowId = (structures.get(r.entryId) || []).find((x) => x.key === r.fieldKey)?.id;
        if (!rowId) return;
        conn.run(insEntryEdge, { entryFieldId: rowId, attachmentId: rec.id, position: i, at });
      });
    }

    // ── 6. 放回显式边 + 删除钩子（软删指向已消失目标的内部指针）──
    const entryIds = new Set(store.entries.map((e) => e.id));
    const liveAttachment = (id: unknown) =>
      !!conn.get('SELECT 1 AS x FROM attachments WHERE id = :id AND deleted_at IS NULL', { id: String(id) });
    for (const r of explicitEntryEdges) {
      if (!entryIds.has(String(r.entry_id)) || !liveAttachment(r.attachment_id)) continue;
      const rowId = (structures.get(String(r.entry_id)) || []).find((x) => x.key === String(r.field_key))?.id;
      if (!rowId) continue;
      conn.run('INSERT INTO entry_attach (entry_field_id, attachment_id, role, position, note, created_at) VALUES (:a,:b,:c,:d,:e,:f)', {
        a: rowId, b: r.attachment_id, c: r.role, d: r.position, e: r.note, f: r.created_at,
      });
    }
    // 删除钩子：条目/字段被删 → 指向它的内部指针行软删（UPDATE deleted_at）。
    // v15：section 指针已在迁移里物理删除，这里不再认。
    for (const p of livePointers) {
      const kind = String(p.kind);
      const target = String(p.target_key);
      let exists = false;
      if (kind === 'entry') exists = !!conn.get('SELECT 1 AS x FROM entries WHERE id = :t', { t: target });
      else if (kind === 'field') exists = !!conn.get('SELECT 1 AS x FROM entry_fields WHERE id = :t', { t: target });
      if (!exists) {
        conn.run('UPDATE attachments SET deleted_at = :at, updated_at = :at WHERE id = :id', { at, id: String(p.id) });
      }
    }

    // ── 7. rev 前进（CAS 语义：锁已在 BEGIN IMMEDIATE 拿到，curRev 不会漂）──
    const newRev = curRev + 1;
    setRev(conn, newRev, at);
    return newRev;
  }, { db, mode: 'IMMEDIATE' });
}

/**
 * 写/修正条目自身结构行（quickAdd / add-field 之后由 service 调用）：
 * 行存在则 UPDATE label/type/spec/fill（position 不动），不存在则追加到末尾。
 * 新补的行 meta 记 `origin='extension'`——移除时硬删而不是脱离。
 *
 * v16：按 **(entry_id, key)** 查行，不按派生 id 查——v16 迁移把旧 key 换成了哈希 key，
 * 但行的 `id` 保持原值（值/历史/引用都挂在 id 上）。用 `entryFieldId(entryId, key)`
 * 去找会找不到旧行、进而 INSERT 出一条重复行，把值留在旧行里看起来像丢了。
 */
export function upsertEntryFieldRows(conn: Conn, entryId: string, defs: FieldDef[]): void {
  if (!defs.length) return;
  const entry = conn.get('SELECT id FROM entries WHERE id = :id', { id: entryId });
  if (!entry) return;
  for (const d of defs) {
    const def = d as unknown as Record<string, unknown>;
    const key = String(def.key);
    const container = def.kind === 'container' || def.type === 'container';
    const shape = {
      label: String(def.label ?? key),
      type: container ? 'container' : String(def.type || 'text'),
      spec: JSON.stringify(def),
      fill: fillMirror(def),
    };
    const hit = conn.get('SELECT id FROM entry_fields WHERE entry_id = :entryId AND key = :key', { entryId, key });
    if (hit) {
      conn.run('UPDATE entry_fields SET label = :label, type = :type, spec = :spec, fill = :fill WHERE id = :id', { id: String(hit.id), ...shape });
    } else {
      const maxPos = Number(conn.scalar('SELECT COALESCE(MAX(position), -1) AS m FROM entry_fields WHERE entry_id = :entryId', { entryId }) ?? -1);
      const maxSort = Number(conn.scalar('SELECT COALESCE(MAX(sort), -1) AS m FROM entry_fields WHERE entry_id = :entryId AND parent IS NULL', { entryId }) ?? -1);
      conn.run(`INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort)
        VALUES (:id, :entryId, :key, :label, :type, :spec, :fill, :position, :meta, 'field', NULL, :sort)`,
        { id: entryFieldId(entryId, key), entryId, key, ...shape, position: maxPos + 1, sort: maxSort + 1, meta: JSON.stringify({ origin: 'extension' }) });
    }
  }
}

/**
 * v15：**从现有条目复制结构**（新建条目时的「克隆结构」语义）。
 *
 * 只复制 entry_fields 行，不复制值：label/type/spec/fill/kind/sort 原样，meta 归零
 * （脱离/归档状态不带过去）。目标条目原有的结构行先清空。返回 false = 源或目标条目不存在。
 *
 * v16：字段 key 是**跨条目全局唯一**的身份（哈希里混了 entry_id），克隆不能照搬——
 * 照搬会让两个条目共用一串 key，且 spec.key / source 袋的 mapped 引用也跟着漂。
 * 所以给字段行按目标条目重新生成 key（内置 source 仍用固定常量），容器 key 是结构
 * 标识（`g1` / `col1`），原样保留；parent 跟着映射；spec.key 与 `mapped` 一起重写。
 */
export function cloneEntryStructure(db: Conn, fromId: string, toId: string): boolean {
  return tx((conn) => {
    if (!conn.get('SELECT 1 AS x FROM entries WHERE id = :id', { id: fromId })) return false;
    if (!conn.get('SELECT 1 AS x FROM entries WHERE id = :id', { id: toId })) return false;
    const rows = conn.all('SELECT * FROM entry_fields WHERE entry_id = :id ORDER BY position, key', { id: fromId }) as Row[];
    conn.run('DELETE FROM entry_fields WHERE entry_id = :id', { id: toId });
    // v16：先给每个（未脱离的）旧 key 算一个目标条目的新 key，parent 与 mapped 才能跟着重写。
    const keyMap = new Map<string, string>();
    for (const r of rows) {
      // 任务 #129：退役 ext 行与旧 extGroup 容器不参与克隆。
      if (isRetiredFieldRow({ type: String(r.type) }) || isLegacyExtGroupRow({ key: String(r.key), kind: String(r.kind), type: String(r.type) })) continue;
      const meta = parseJson(r.meta, {}) as Record<string, unknown>;
      if (meta && meta.detached) continue;
      const oldKey = String(r.key);
      const container = String(r.kind) === 'container' || String(r.type) === 'group';
      keyMap.set(oldKey, container || isSourceKey(oldKey) ? oldKey : newFieldKey(toId));
    }
    rows.forEach((r, index) => {
      // 已脱离（meta.detached）的行不复制：它在源条目里是「已移除」，克隆不应复活。
      // 任务 #129：退役 ext 行与旧 extGroup 容器同理。
      if (isRetiredFieldRow({ type: String(r.type) }) || isLegacyExtGroupRow({ key: String(r.key), kind: String(r.kind), type: String(r.type) })) return;
      const meta = parseJson(r.meta, {}) as Record<string, unknown>;
      if (meta && meta.detached) return;
      const oldKey = String(r.key);
      const container = String(r.kind) === 'container' || String(r.type) === 'group';
      // v16：字段换一个属于目标条目的哈希 key；容器（结构标识）与内置 source 原样。
      const key = keyMap.get(oldKey)!;
      const parentOld = r.parent == null ? null : String(r.parent);
      conn.run(
        `INSERT INTO entry_fields (id, entry_id, key, label, type, spec, fill, position, meta, kind, parent, sort)
         VALUES (:id, :entryId, :key, :label, :type, :spec, :fill, :position, '{}', :kind, :parent, :sort)`,
        {
          id: entryFieldId(toId, key), entryId: toId, key,
          label: String(r.label ?? ''), type: String(r.type),
          spec: rewriteCloneSpec(r.spec, key, keyMap), fill: r.fill == null ? null : String(r.fill),
          position: Number(r.position) || index,
          kind: container ? 'container' : 'field',
          parent: parentOld === null ? null : keyMap.get(parentOld) ?? null,
          sort: Number(r.sort) || 0,
        },
      );
    });
    setRev(conn, getRev(conn) + 1, nowIso());
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

/** 克隆时重写 spec：字段换新 key，容器保留 props；`mapped` 里的旧 key 跟着映射。 */
function rewriteCloneSpec(raw: unknown, key: string, keyMap: Map<string, string>): string {
  const spec = parseJson(raw, {}) as Record<string, unknown>;
  if ('key' in spec) spec.key = key;
  if (Array.isArray(spec.mapped)) spec.mapped = spec.mapped.map((x) => keyMap.get(String(x)) ?? x);
  return JSON.stringify(spec);
}

/**
 * 任务 #20：条目级字段移除的两个直接写（不动 Store 对象，所以走独立事务 + rev 前进）。
 *
 * detach/restore = 只翻 meta 的 `detached` 标记：行、值、边全保留（restore 即原样回来）。
 * 行不存在返回 false（调用方据此报 NOT_FOUND，事务里不落任何写）。
 */
export function setEntryFieldDetached(db: Conn, entryId: string, rowId: string, detached: boolean): boolean {
  return tx((conn) => {
    const r = conn.get('SELECT meta FROM entry_fields WHERE id = :id AND entry_id = :entryId', { id: rowId, entryId });
    if (!r) return false;
    const meta = parseJson(r.meta, {}) as Record<string, unknown>;
    if (detached) meta.detached = 1;
    else delete meta.detached;
    conn.run('UPDATE entry_fields SET meta = :meta WHERE id = :id', { meta: JSON.stringify(meta), id: rowId });
    setRev(conn, getRev(conn) + 1, nowIso());
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

/**
 * #69：改条目结构行里**容器**的 spec.keys（字段移入/移出组的历史入口）。
 * 与 updateEntryFieldDef 同一条纪律：只写这一条的结构行、rev 前进。
 */
export function setEntryGroupKeys(db: Conn, entryId: string, rowId: string, keys: string[]): boolean {
  return tx((conn) => {
    const r = conn.get('SELECT spec FROM entry_fields WHERE id = :id AND entry_id = :entryId', { id: rowId, entryId });
    if (!r) return false;
    const spec = parseJson(r.spec, {}) as Record<string, unknown>;
    spec.keys = keys;
    conn.run('UPDATE entry_fields SET spec = :spec WHERE id = :id', { spec: JSON.stringify(spec), id: rowId });
    setRev(conn, getRev(conn) + 1, nowIso());
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

/**
 * 条目结构行的**属性**更新：只改 label（名称）+ spec 里的同名字段。
 * 值（field_data）不碰；行不存在返回 false。
 * v16：hint 列退役——描述改走 `meta.comments`（appendFieldComment）。
 */
export function updateEntryFieldDef(
  db: Conn,
  entryId: string,
  rowId: string,
  patch: { label?: string },
): boolean {
  return tx((conn) => {
    const r = conn.get('SELECT label, spec FROM entry_fields WHERE id = :id AND entry_id = :entryId', { id: rowId, entryId });
    if (!r) return false;
    const spec = parseJson(r.spec, {}) as Record<string, unknown>;
    const label = patch.label !== undefined ? patch.label : String(r.label ?? spec.label ?? '');
    spec.label = label;
    conn.run('UPDATE entry_fields SET label = :label, spec = :spec WHERE id = :id', {
      label, spec: JSON.stringify(spec), id: rowId,
    });
    setRev(conn, getRev(conn) + 1, nowIso());
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

/** v16：给结构行追加一条评论（meta.comments）。返回追加后的完整评论数组。 */
export function appendFieldComment(
  db: Conn,
  entryId: string,
  rowId: string,
  comment: { id: string; text: string; at?: string },
): Array<{ id: string; text: string; at?: string }> | null {
  return tx((conn) => {
    const r = conn.get('SELECT meta FROM entry_fields WHERE id = :id AND entry_id = :entryId', { id: rowId, entryId });
    if (!r) return null;
    const meta = parseJson(r.meta, {}) as Record<string, unknown>;
    const list = Array.isArray(meta.comments) ? meta.comments.slice() : [];
    list.push(comment);
    meta.comments = list;
    conn.run('UPDATE entry_fields SET meta = :meta WHERE id = :id', { meta: JSON.stringify(meta), id: rowId });
    setRev(conn, getRev(conn) + 1, nowIso());
    return list as Array<{ id: string; text: string; at?: string }>;
  }, { db, mode: 'IMMEDIATE' });
}

/** 扩展行硬删：field_data / entry_attach 随 CASCADE 走；kind='field' 的内部指针按删除钩子口径软删。 */
export function deleteEntryFieldRow(db: Conn, entryId: string, rowId: string): boolean {
  return tx((conn) => {
    const r = conn.get('SELECT 1 AS x FROM entry_fields WHERE id = :id AND entry_id = :entryId', { id: rowId, entryId });
    if (!r) return false;
    const at = nowIso();
    conn.run('DELETE FROM entry_fields WHERE id = :id', { id: rowId });
    // v5 没有外键，历史随结构行一起显式删（行没了，版本不该留）。
    conn.run('DELETE FROM field_history WHERE entry_field_id = :id', { id: rowId });
    conn.run("UPDATE attachments SET deleted_at = :at, updated_at = :at WHERE kind = 'field' AND target_key = :id AND deleted_at IS NULL", { at, id: rowId });
    setRev(conn, getRev(conn) + 1, at);
    return true;
  }, { db, mode: 'IMMEDIATE' });
}

/**
 * 一致性检查：kind ∈ ('entry','field') 且 deleted_at IS NULL 且 target 不存在 → 漂移。
 * 历史 section 指针已由 v15 物理删除；如仍有残留，直接算漂移。
 * @returns 漂移的指针行
 */
export function findDriftedPointers(db: Conn): Row[] {
  const out: Row[] = [];
  for (const kind of ['entry', 'field'] as const) {
    const rows = db.all(
      "SELECT id, kind, target_key FROM attachments WHERE kind = :kind AND deleted_at IS NULL ORDER BY rowid",
      { kind },
    );
    for (const r of rows) {
      const target = String(r.target_key);
      if (kind === 'entry') {
        if (!db.get('SELECT 1 AS x FROM entries WHERE id = :t', { t: target })) out.push(r);
      } else if (!db.get('SELECT 1 AS x FROM entry_fields WHERE id = :t', { t: target })) out.push(r);
    }
  }
  // 残留的 section 指针（迁移前遗留）同样视为漂移。
  const stale = db.all("SELECT id, kind, target_key FROM attachments WHERE kind = 'section' AND deleted_at IS NULL");
  out.push(...stale);
  return out;
}