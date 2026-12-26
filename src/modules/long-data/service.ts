// long-data 模块门面：系统内置「长键值对」区域（field_data_long）的 CLI / HTTP 同源出口。
//
// 定位：`long-data:<id>`，像内置文件一样可被字段引用；一条记录 = 一个长值 + ext 元信息，
// 按 field_data_id 归组（可分页列出）；不做版本管理（更新即覆盖）。
import { storeDb } from '../../core/store.ts';
import { badInput, notFound } from '../../core/errors.ts';
import {
  findLongData, getLongData, listLongData, removeLongData, saveLongData,
  type LongDataRecord, type LongDataSummary,
} from '../../core/long-data.ts';

export function getLongDataAction(ctx: { ref?: unknown; 'meta-only'?: boolean }) {
  const db = storeDb();
  const rec = getLongData(ctx.ref, { includeValue: ctx['meta-only'] !== true }, db);
  return rec as LongDataRecord;
}

export function renderGet(d: LongDataRecord): string[] {
  const lines = [`${d.ref}  ${d.bytes} B  ${d.updatedAt}`];
  if (d.fieldDataId) lines.push(`归属字段值：${d.fieldDataId}`);
  if (Object.keys(d.ext).length) lines.push(`ext：${JSON.stringify(d.ext)}`);
  if (d.value) lines.push('', d.value);
  return lines;
}

export function listLongDataAction(ctx: {
  'field-data-id'?: unknown;
  limit?: unknown;
  offset?: unknown;
  'include-value'?: boolean;
}) {
  return listLongData({
    fieldDataId: ctx['field-data-id'],
    limit: ctx.limit,
    offset: ctx.offset,
    includeValue: ctx['include-value'] === true,
  }, storeDb());
}

export function renderList(d: ReturnType<typeof listLongDataAction>): string[] {
  const lines = [`long-data ${d.total} 条（本页 ${d.count} 条，offset ${d.offset}）`];
  for (const item of d.items as LongDataSummary[]) {
    lines.push(`  ${item.ref}  ${item.bytes} B${item.fieldDataId ? `  owner=${item.fieldDataId}` : ''}  ${JSON.stringify(item.ext)}`);
  }
  if (!d.items.length) lines.push('（没有匹配的 long-data）');
  return lines;
}

export function putLongDataAction(ctx: {
  id?: unknown;
  'field-data-id'?: unknown;
  value?: unknown;
  ext?: unknown;
  'dry-run'?: boolean;
}) {
  if (ctx.value === undefined || ctx.value === null) throw badInput('要给 --value <长值>（长内容写 @文件）');
  const value = typeof ctx.value === 'string' ? ctx.value : JSON.stringify(ctx.value);
  const ext = ctx.ext && typeof ctx.ext === 'object' && !Array.isArray(ctx.ext) ? ctx.ext as Record<string, unknown> : {};
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, wouldWrite: { id: ctx.id ?? '', bytes: Buffer.byteLength(value, 'utf8'), ext } };
  }
  const db = storeDb();
  const rec = saveLongData({
    id: ctx.id, fieldDataId: ctx['field-data-id'], value, ext, at: new Date().toISOString(),
  }, db);
  return { status: 'ok' as const, ...rec };
}

export function renderPut(d: ReturnType<typeof putLongDataAction>): string[] {
  const anyD = d as any;
  if (anyD.dryRun) {
    const w = anyD.wouldWrite as { id: string; bytes: number };
    return [`试运行（未落盘）：将写入 long-data ${w.id || '（新 id）'}（${w.bytes} B）`];
  }
  return [`已写入 ${anyD.ref}（${anyD.bytes} B）`];
}

export function removeLongDataAction(ctx: { ref?: unknown; 'dry-run'?: boolean }) {
  const db = storeDb();
  const target = findLongData(ctx.ref, { includeValue: false }, db);
  if (!target && ctx['dry-run']) {
    // 不存在也要报可读错误（下面统一 notFound）
  }
  if (!target) throw notFound(`long-data 记录不存在：${String(ctx.ref ?? '')}`);
  if (ctx['dry-run']) {
    return { status: 'skipped' as const, dryRun: true, wouldRemove: { id: target.id, ref: target.ref, bytes: target.bytes } };
  }
  removeLongData(target.id, db);
  return { status: 'ok' as const, removed: target.ref, id: target.id };
}

export function renderRemove(d: ReturnType<typeof removeLongDataAction>): string[] {
  const anyD = d as any;
  if (anyD.dryRun) return [`试运行（未落盘）：将删除 ${anyD.wouldRemove.ref}`];
  return [`已删除 ${anyD.removed}`];
}
