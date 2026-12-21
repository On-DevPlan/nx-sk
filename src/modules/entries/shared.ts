import { isDetachedField, isRetiredFieldRow, type EntryFieldView, type Store } from '../../core/store.ts';
import { newFieldKey } from '../../core/db/identity.ts';
import { conflict } from '../../core/errors.ts';
import { resolveEntry } from '../../core/locator.ts';
import { SCALAR_FIELD_TYPES, inferFieldType, looksSecretish } from '../../core/fields.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import { sealOf } from '../../core/fields/seal.ts';
import { sealScalar } from '../../core/fields/seal-common.ts';
import type { FieldDef } from '../../shared/fields/types.ts';
import { isContainerDef } from '../../shared/defTree.ts';

/** 条目定位：id 优先，其次唯一标题；重名时报 CONFLICT 让调用方用 id 指定。 */
export { resolveEntry };
/**
 * 任务 #63：ref 为空时回落到 settings.defaultEntry（只在读 / 改内容的命令上使用；
 * 删除、移动、改名类动作必须显式给 id）。实现只有一份，在 core/default-entry.ts。
 */
export { resolveEntryOr } from '../../core/default-entry.ts';

export function mergeInputs(set: unknown, data: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (data && typeof data === 'object') {
    // 兼容 `{values:{...}}` 与直接扁平 `{字段: 值}` 两种写法
    const d = data as Record<string, unknown>;
    Object.assign(out, d.values && typeof d.values === 'object' ? d.values : d);
  }
  if (set && typeof set === 'object') Object.assign(out, set);
  return out;
}

/** 在一组字段定义里按 key / label 解析（key 精确优先）。 */
export function resolveDef(defs: FieldDef[], rawKey: unknown): FieldDef | null {
  const key = String(rawKey).trim();
  return defs.find((x) => x.key === key || x.label === key) || null;
}

/**
 * 在**条目自身结构行**里解析用户敲的键。
 * key 精确优先，其次 label；同类多命中 = 二义，报 CONFLICT 并列出行 id。
 */
export function resolveOwnRow(ownRows: EntryFieldView[] | null | undefined, rawKey: unknown): FieldDef | null {
  const rows = ownRows || [];
  const key = String(rawKey).trim();
  const byKey = rows.filter((r) => r.key === key);
  const pool = byKey.length ? byKey : rows.filter((r) => String(r.label ?? '') === key);
  if (!pool.length) return null;
  const chosen = pool;
  if (chosen.length > 1) {
    throw conflict(`字段定位「${key}」在条目自身结构里有 ${chosen.length} 行命中（${chosen.map((r) => r.id).join(', ')}），请用键名精确指定`);
  }
  return chosen[0].spec as unknown as FieldDef;
}

/**
 * 把一个既不在结构行里的键推断成**扩展字段** def。
 *
 * v16：用户敲的词是**名称**（label），不是 key——key 由系统生成（哈希）。
 * `entryId` 参与哈希，保证跨条目唯一；同一条目里反复加字段由随机后缀区分。
 */
export function inferExtensionField(rawKey: unknown, rawValue: unknown, entryId: unknown): FieldDef {
  const label = String(rawKey).trim();
  let type: string = inferFieldType(rawValue);
  // 名称长得像凭据（密码 / 令牌 / 密钥 / 账号…）→ **直接建成密文字段**。
  // 刻意只对标量值生效：数组类（附件 / 结构清单 / 资料袋）有自己的形状，不能改类型。
  if (looksSecretish(label) && SCALAR_FIELD_TYPES.has(type)) type = 'secret';
  return {
    key: newFieldKey(entryId),
    label,
    type: type as FieldDef['type'],
  } as FieldDef;
}

/**
 * 写入归一的**唯一入口**：类型相关的分支都在 `core/fields/behaviors/<type>.ts`，
 * 这里只保留「空值 = 清空」这条与类型无关的约定。
 */
export function normalizeValue(def: FieldDef, raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  return behaviorOf(def.type).coerce(def, raw);
}

export function isPlainRow(x: unknown): boolean {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export async function prepareValue(def: FieldDef, raw: unknown, current: unknown): Promise<unknown> {
  // 类型级封装（清单行 / 表格列 / secret）查表；其余类型回到「敏感标量」那条与类型无关的分支。
  const seal = sealOf(def.type);
  if (seal) return seal({ def, raw, current });
  // v15：敏感判据只看这一行的定义本身（不再有模板字典）。
  if (!(def.sensitive === true || def.type === 'secret')) return normalizeValue(def, raw);
  return sealScalar({ def, raw, current });
}

/**
 * 趟 A：解析字段、算出要写进去的值。
 *
 * **不认识的键不再报错**——先查条目自身结构行，没有就按值推断成扩展字段。
 * 返回值里的 `newFields` 交给 upsertEntryFields 把占位行归正。
 */
export async function prepareWrite({ entryId = '', ownRows = null, currentValues = {}, incoming }: {
  /** v16：新扩展字段的哈希 key 要用条目 id 参与。 */
  entryId?: string;
  ownRows?: EntryFieldView[] | null;
  currentValues?: Record<string, unknown>;
  incoming: Record<string, unknown>;
}): Promise<{ values: Record<string, unknown>; newFields: FieldDef[] }> {
  const newFields: FieldDef[] = [];
  const values: Record<string, unknown> = {};
  for (const [rawKey, rawValue] of Object.entries(incoming)) {
    let def = resolveOwnRow(ownRows, rawKey);
    if (!def) {
      def = inferExtensionField(rawKey, rawValue, entryId);
      newFields.push(def);
    }
    values[def.key] = await prepareValue(def, rawValue, currentValues[def.key]);
  }
  return { values, newFields };
}

/** 条目名：没有模板 titleField 了，取第一个非空标量值（跳过容器与复杂对象）。 */
export function autoTitle(values: Record<string, unknown>): string {
  for (const v of Object.values(values)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      const s = String(v).trim();
      if (s) return s;
    }
  }
  return '';
}

/** 条目自身行里的叶子字段定义（脱离行不算——值已不进 values，定义也不该出现在任何读出口）。 */
export function defsForEntry(ownRows: EntryFieldView[] | null | undefined): FieldDef[] {
  const defs = (ownRows || [])
    .filter((r) => r.kind !== 'container' && !isDetachedField(r) && !isRetiredFieldRow(r))
    .map((r) => r.spec as unknown as FieldDef);
  // 容器不是字段、没有值：读侧只认叶子字段。
  return defs.filter((d) => !isContainerDef(d));
}

/** Store 里某条目的结构行（helper，避免每个模块都自己取 map）。 */
export function rowsOf(structures: Map<string, EntryFieldView[]>, entryId: string): EntryFieldView[] {
  return structures.get(entryId) || [];
}

/** 给一组条目建立统一的 payload（values 已序列化、结构已摊平）。 */
export type EntryStore = Store;