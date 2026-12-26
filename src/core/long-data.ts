// 系统内置「长键值对」区域（`field_data_long`）的读写。
//
// 定位：像附件库（files）一样的内部实体，但数据住在 DB 里、不走磁盘目录：
//   · 一条记录 = id + 归属字段值行 field_data_id + 长值 value(TEXT) + ext(JSON 元信息)；
//   · 不做版本管理（更新即覆盖；需要历史的字段自己管）；
//   · 可按 field_data_id 列出（支持 limit/offset 分批）或按 id 批量取；
//   · 默认只读元信息（ext / bytes），要 value 时显式传 includeValue —— 长内容不随轻读下发。
import type { Conn, Row } from './db/driver.ts';
import { currentDb } from './db/tx.ts';
import { nowIso, newId } from './ids.ts';
import { badInput, notFound } from './errors.ts';
import { formatLongDataRef, normalizeLongDataExt, parseLongDataRef, isValidLongDataId } from '../shared/long-data.ts';

export interface LongDataRecord {
  id: string;
  ref: string;
  fieldDataId: string;
  value: string;
  ext: Record<string, unknown>;
  bytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface LongDataSummary {
  id: string;
  ref: string;
  fieldDataId: string;
  bytes: number;
  ext: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

function parseExt(text: unknown): Record<string, unknown> {
  if (typeof text !== 'string' || !text) return {};
  try { return normalizeLongDataExt(JSON.parse(text)); } catch { return {}; }
}

function rowToRecord(row: Row, includeValue = true): LongDataRecord {
  const value = String(row.value ?? '');
  const ext = parseExt(row.ext);
  const id = String(row.id);
  const base: LongDataRecord = {
    id,
    ref: formatLongDataRef(id),
    fieldDataId: String(row.field_data_id ?? ''),
    value: includeValue ? value : '',
    ext,
    bytes: Buffer.byteLength(value, 'utf8'),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
  return base;
}

function rowToSummary(row: Row): LongDataSummary {
  const rec = rowToRecord(row, false);
  return {
    id: rec.id, ref: rec.ref, fieldDataId: rec.fieldDataId, bytes: rec.bytes,
    ext: rec.ext, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
  };
}

export function newLongDataId(): string {
  return newId('ld');
}

export interface SaveLongDataInput {
  id?: unknown;
  fieldDataId?: unknown;
  value?: unknown;
  ext?: unknown;
  at?: string;
}

/** 写入（新建或按 id 覆盖更新；不做版本管理）。必须在同步上下文里调用。 */
export function saveLongData(input: SaveLongDataInput, db: Conn = currentDb()): LongDataRecord {
  const at = String(input.at || nowIso());
  let id: string;
  if (input.id !== undefined && input.id !== null && input.id !== '') {
    const parsed = parseLongDataRef(input.id);
    if (!parsed) throw badInput(`long-data id 非法：${JSON.stringify(input.id)}`);
    id = parsed;
  } else {
    id = newLongDataId();
  }
  const value = typeof input.value === 'string' ? input.value : (input.value === undefined || input.value === null ? '' : JSON.stringify(input.value));
  const ext = normalizeLongDataExt(input.ext);
  const fieldDataId = String(input.fieldDataId ?? '');
  const cur = db.get('SELECT id, created_at FROM field_data_long WHERE id = :id', { id });
  if (cur) {
    db.run(
      'UPDATE field_data_long SET field_data_id = :fieldDataId, value = :value, ext = :ext, updated_at = :at WHERE id = :id',
      { id, fieldDataId, value, ext: JSON.stringify(ext), at },
    );
  } else {
    db.run(
      'INSERT INTO field_data_long (id, field_data_id, value, ext, created_at, updated_at) VALUES (:id, :fieldDataId, :value, :ext, :at, :at)',
      { id, fieldDataId, value, ext: JSON.stringify(ext), at },
    );
  }
  return getLongData(id, {}, db)!;
}

/** 按定位符取一条；不存在返回 null（不抛）。 */
export function findLongData(ref: unknown, { includeValue = true }: { includeValue?: boolean } = {}, db: Conn = currentDb()): LongDataRecord | null {
  const id = parseLongDataRef(ref);
  if (!id) return null;
  const row = db.get('SELECT * FROM field_data_long WHERE id = :id', { id });
  if (!row) return null;
  return rowToRecord(row, includeValue);
}

/** 按定位符取一条；不存在抛 NOT_FOUND（给 action / service 用）。 */
export function getLongData(ref: unknown, opts: { includeValue?: boolean } = {}, db: Conn = currentDb()): LongDataRecord | null {
  const id = parseLongDataRef(ref);
  if (!id) throw badInput(`无法解析 long-data 定位符：${JSON.stringify(ref ?? '')}（写法：long-data:<id>）`);
  const rec = findLongData(id, opts, db);
  if (!rec) throw notFound(`long-data 记录不存在：${id}`);
  return rec;
}

export interface ListLongDataQuery {
  fieldDataId?: unknown;
  ids?: unknown[];
  limit?: unknown;
  offset?: unknown;
  includeValue?: boolean;
}

/** 列表（支持按 field_data_id / ids 筛选与 limit/offset 分批；默认只出元信息）。 */
export function listLongData(query: ListLongDataQuery = {}, db: Conn = currentDb()) {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  const owner = query.fieldDataId !== undefined && query.fieldDataId !== null ? String(query.fieldDataId) : '';
  if (owner) { where.push('field_data_id = :owner'); params.owner = owner; }
  const idList = (Array.isArray(query.ids) ? query.ids : [])
    .map((x) => parseLongDataRef(x))
    .filter((x): x is string => !!x);
  if (Array.isArray(query.ids)) {
    if (!idList.length) return { count: 0, total: 0, limit: 0, offset: 0, hasMore: false, items: [] as Array<LongDataSummary & { value?: string }> };
    const keys = idList.map((_, i) => `:id${i}`);
    where.push(`id IN (${keys.join(', ')})`);
    idList.forEach((id, i) => { params[`id${i}`] = id; });
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(db.scalar(`SELECT count(*) AS c FROM field_data_long ${whereSql}`, params) ?? 0);
  const rawLimit = Number(query.limit);
  const rawOffset = Number(query.offset);
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.trunc(rawOffset) : 0;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 0;
  const pageSql = `${whereSql} ORDER BY created_at ASC, id ASC${limit ? ` LIMIT ${limit} OFFSET ${offset}` : offset ? ` LIMIT -1 OFFSET ${offset}` : ''}`;
  const rows = db.all(`SELECT * FROM field_data_long ${pageSql}`, params);
  const items = rows.map((r) => {
    const s = rowToSummary(r);
    return query.includeValue === true ? { ...s, value: String(r.value ?? '') } : s;
  });
  return {
    count: items.length,
    total,
    limit: limit || total,
    offset,
    hasMore: offset + items.length < total,
    items,
  };
}

/** 只读元信息（不取 value）；不存在返回 null。 */
export function findLongDataMeta(ref: unknown, db: Conn = currentDb()): LongDataSummary | null {
  const id = parseLongDataRef(ref);
  if (!id) return null;
  const row = db.get('SELECT * FROM field_data_long WHERE id = :id', { id });
  return row ? rowToSummary(row) : null;
}

/** 删一条（不存在返回 false）。 */
export function removeLongData(ref: unknown, db: Conn = currentDb()): boolean {
  const id = parseLongDataRef(ref);
  if (!id) throw badInput(`无法解析 long-data 定位符：${JSON.stringify(ref ?? '')}`);
  const res = db.run('DELETE FROM field_data_long WHERE id = :id', { id });
  return res.changes > 0;
}

/** 只更新 ext 元信息（不碰 value，避免为了改名字把长内容读出来）。 */
export function setLongDataMeta(ref: unknown, ext: Record<string, unknown>, db: Conn = currentDb()): boolean {
  const id = parseLongDataRef(ref);
  if (!id) return false;
  const res = db.run('UPDATE field_data_long SET ext = :ext, updated_at = :at WHERE id = :id', {
    id, ext: JSON.stringify(normalizeLongDataExt(ext)), at: nowIso(),
  });
  return res.changes > 0;
}

/** 清理某归属字段值下不再被引用的 long-data（keepIds 为空 = 全删）。返回删掉的数量。 */
export function pruneOwnerLongData(fieldDataId: string, keepIds: Iterable<string>, db: Conn = currentDb()): number {
  const keep = [...new Set([...keepIds].filter(isValidLongDataId))];
  const rows = db.all('SELECT id FROM field_data_long WHERE field_data_id = :owner', { owner: fieldDataId });
  let removed = 0;
  for (const r of rows) {
    const id = String(r.id);
    if (keep.includes(id)) continue;
    db.run('DELETE FROM field_data_long WHERE id = :id', { id });
    removed += 1;
  }
  return removed;
}

/** 清理孤儿归属（field_data 行已不存在的记录；field_data_id='' 的独立记录保留）。 */
export function pruneOrphanLongData(db: Conn = currentDb()): number {
  const res = db.run("DELETE FROM field_data_long WHERE field_data_id <> '' AND field_data_id NOT IN (SELECT id FROM field_data)");
  return res.changes;
}

export function renderLongData(record: LongDataRecord): string[] {
  const lines = [
    `${record.ref}  ${record.bytes} B  ${record.updatedAt}`,
  ];
  if (record.fieldDataId) lines.push(`归属字段值：${record.fieldDataId}`);
  if (Object.keys(record.ext).length) lines.push(`ext：${JSON.stringify(record.ext)}`);
  if (record.value) lines.push('', record.value);
  return lines;
}
