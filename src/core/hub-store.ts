// hub 字段（svg-hub / html-hub）的读写定位：找到「条目的哪个字段」、读值、写回。
//
// 与 mindmap / dbdesign 同一口径：不 import entries 模块，只读 core 的结构行；
// 写入前过一遍 `behaviorOf(kind).coerce`，保证落盘形状与 entry update 完全一致。
import { badInput, notFound } from './errors.ts';
import { loadStore, entryStructures, mutateStore } from './store.ts';
import { resolveEntryOr } from './default-entry.ts';
import { isContainerDef } from '../shared/defTree.ts';
import { behaviorOf } from './fields/registry.ts';
import { HUB_META, HUB_SLOTS, parseHubDoc } from '../shared/hub.ts';
import type { HubKind } from '../shared/hub.ts';
import type { FieldDef, HubDoc } from '../shared/fields/types.ts';

export interface HubLocated {
  kind: HubKind;
  entryId: string;
  entryTitle: string;
  fieldKey: string;
  fieldLabel: string;
  def: FieldDef;
  doc: HubDoc;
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

/**
 * 定位 hub 字段：给了 --field 按 key / 名称找；省略时要求条目里恰好有一个该类型字段
 * （大多数条目只会有一个 HTML 原型库 / SVG 演示库，省得每次写 --field）。
 */
export async function locateHub(kind: HubKind, entry: unknown, field: unknown): Promise<HubLocated> {
  const meta = HUB_META[kind];
  const store = await loadStore();
  const target = resolveEntryOr(store, entry);
  const rows = entryStructures(store).get(target.id) || [];
  const fieldName = String(field ?? '').trim();
  let def: FieldDef | null = null;
  if (fieldName) {
    def = findFieldDef(rows, fieldName);
  } else {
    const hubs = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => r.spec as unknown as FieldDef)
      .filter((d) => d && !isContainerDef(d) && d.type === kind);
    if (hubs.length === 1) def = hubs[0];
    else if (hubs.length > 1) {
      const names = hubs.map((d) => `${d.label || d.key}`).join('、');
      throw badInput(`条目「${target.title || target.id}」有 ${hubs.length} 个${meta.label}字段（${names}）——请用 --field 指定`);
    }
  }
  if (!def) {
    const names = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => String((r.spec as { label?: string } | null)?.label || r.key))
      .join('、') || '（没有字段）';
    throw notFound(`条目「${target.title || target.id}」没有字段「${fieldName || meta.label}」——现有：${names}；先用 nx-sk entry block-add --type ${kind} 建一个`);
  }
  if (def.type !== kind) {
    throw badInput(`字段「${def.label}」是 ${def.type}，不是 ${kind}（${meta.label}）——先用 nx-sk entry block-add --type ${kind} 建一个`);
  }
  const raw = target.values[def.key];
  return {
    kind,
    entryId: target.id,
    entryTitle: target.title,
    fieldKey: def.key,
    fieldLabel: String(def.label || def.key),
    def,
    doc: parseHubDoc(raw, kind),
  };
}

/** 写回整个 hub 值：过字段行为的 coerce（与 entry update 同一份形状）。 */
export async function writeHubDoc(loc: HubLocated, doc: HubDoc): Promise<void> {
  const def = { ...loc.def, key: loc.fieldKey, label: loc.fieldLabel, type: loc.kind } as FieldDef;
  const value = behaviorOf(loc.kind).coerce(def, doc);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
}

/** 从 CLI flags 里收集 `--code-<slot>`（每个 hub 只认自己的槽位名）。 */
export function slotsFromFlags(kind: HubKind, ctx: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slot of HUB_SLOTS[kind]) {
    const raw = ctx[`code-${slot}`];
    if (raw !== undefined && raw !== null) out[slot] = String(raw);
  }
  return out;
}
