// rive / blender 字段的读写定位：找到「条目的哪个字段」、读值、写回。
// 与 core/hub-store.ts 同口径，不 import entries 模块，只读 core 的结构行；
// 写入前过一遍 behaviorOf(kind).coerce，保证落盘形状与 entry update 完全一致。
import { badInput, notFound } from './errors.ts';
import { loadStore, entryStructures, mutateStore } from './store.ts';
import { resolveEntryOr } from './default-entry.ts';
import { isContainerDef } from '../shared/defTree.ts';
import { behaviorOf } from './fields/registry.ts';
import { BINARY_ASSET_META, parseBinaryAsset } from '../shared/binary-asset.ts';
import type { BinaryAssetKind } from '../shared/binary-asset.ts';
import type { BinaryAssetDoc } from '../shared/binary-asset.ts';
import type { FieldDef } from '../shared/fields/types.ts';

export interface BinaryAssetLocated {
  kind: BinaryAssetKind;
  entryId: string;
  entryTitle: string;
  fieldKey: string;
  fieldLabel: string;
  def: FieldDef;
  doc: BinaryAssetDoc;
}

function findFieldDef(rows: Array<{ key: string; label: string; kind: string; spec: unknown }>, rawKey: unknown): FieldDef | null {
  const key = String(rawKey ?? '').trim();
  if (!key) return null;
  const byKey = rows.filter((r) => r.key === key);
  const pool = byKey.length ? byKey : rows.filter((r) => String(r.label ?? '') === key);
  if (pool.length > 1) {
    throw badInput(`字段定位「${key}」在条目结构里有 ${pool.length} 行命中，请用字段 id 精确指定`);
  }
  const row = pool[0];
  if (!row || row.kind === 'container') return null;
  const def = row.spec as unknown as FieldDef;
  return def && !isContainerDef(def) ? def : null;
}

/** 定位二进制资产字段：给了 --field 按 key / 名称找；省略时要求条目里恰好有一个该类型字段。 */
export async function locateBinaryAsset(
  kind: BinaryAssetKind,
  entry: unknown,
  field: unknown,
): Promise<BinaryAssetLocated> {
  const meta = BINARY_ASSET_META[kind];
  const store = await loadStore();
  const target = resolveEntryOr(store, entry);
  const rows = entryStructures(store).get(target.id) || [];
  const fieldName = String(field ?? '').trim();
  let def: FieldDef | null = null;
  if (fieldName) {
    def = findFieldDef(rows, fieldName);
  } else {
    const typed = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => r.spec as unknown as FieldDef)
      .filter((d) => d && !isContainerDef(d) && d.type === kind);
    if (typed.length === 1) def = typed[0];
    else if (typed.length > 1) {
      const names = typed.map((d) => `${d.label || d.key}`).join('、');
      throw badInput(`条目「${target.title || target.id}」有 ${typed.length} 个${meta.label}字段（${names}）——请用 --field 指定`);
    }
  }
  if (!def) {
    const names = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => String((r.spec as { label?: string } | null)?.label || r.key))
      .join('、') || '（没有字段）';
    throw notFound(`条目「${target.title || target.id}」没有字段「${fieldName || meta.label}」——现有：${names}；先用 nx-sk entry add-field --type ${kind} 建一个`);
  }
  if (def.type !== kind) {
    throw badInput(`字段「${def.label}」是 ${def.type}，不是 ${kind}（${meta.label}）——先用 nx-sk entry add-field --type ${kind} 建一个`);
  }
  const raw = target.values[def.key];
  return {
    kind,
    entryId: target.id,
    entryTitle: target.title,
    fieldKey: def.key,
    fieldLabel: String(def.label || def.key),
    def,
    doc: parseBinaryAsset(raw, kind),
  };
}

/** 写回整个字段值：过字段行为的 coerce（与 entry update 同一份形状）。 */
export async function writeBinaryAssetDoc(loc: BinaryAssetLocated, doc: BinaryAssetDoc): Promise<void> {
  const def = { ...loc.def, key: loc.fieldKey, label: loc.fieldLabel, type: loc.kind } as FieldDef;
  const value = behaviorOf(loc.kind).coerce(def, doc);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
}
