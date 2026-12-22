import {
  detachEntryField, entryStructures, isDetachedField, isExtensionField, loadStore, removeEntryFieldRow,
  updateEntryFieldRow, upsertEntryFields, appendFieldCommentRow, type EntryFieldView,
} from '../../core/store.ts';
import { newFieldKey } from '../../core/db/identity.ts';
import { badInput, conflict, notFound } from '../../core/errors.ts';
import { SOURCE_FIELD, isSensitiveField } from '../../core/fields.ts';
import { serializeEntry } from '../../core/render.ts';
import { sensitiveViewer } from '../../core/vault.ts';
import { computeTable, renderTableText } from '../../shared/fields/table/index.ts';
import { FIELD_TYPES, canonicalFieldType, type FieldDef } from '../../shared/fields/types.ts';
import { flattenTree, rowsToTree } from '../../shared/structureTree.ts';
import { getEntry, renderEntryGet, updateEntry } from './crud.ts';
import { defsForEntry, resolveEntry, resolveEntryOr } from './shared.ts';

/** 字段字典：agent 在填之前必须先看这个。v15 起按**条目**列，不再有模板字典。 */
export async function fieldDictionary({ entry }: { entry?: string } = {}) {
  const store = await loadStore();
  const structures = entryStructures(store);
  const targets = entry ? [resolveEntryOr(store, entry)] : store.entries;
  const shapes = targets.map((e) => {
    const rows = structures.get(e.id) || [];
    const tree = rowsToTree(rows);
    return {
      id: e.id,
      title: e.title,
      titleField: null,
      titleLabel: '名称',
      groups: tree.filter((r) => r.kind === 'container' && r.parent === null)
        .map((r) => ({ id: r.key, title: String(r.props.title || r.label) })),
      structure: flattenTree(tree).map(({ row, depth }) => ({
        key: row.key,
        kind: row.kind,
        label: row.label,
        parent: row.parent,
        depth,
        ...(row.kind === 'container' ? { props: row.props } : {}),
      })),
      fields: defsForEntry(rows).map((x) => ({
        key: x.key, label: x.label, type: x.type,
        group: (x as { parent?: string | null }).parent || undefined,
        fields: ((x as unknown as { fields?: unknown[] }).fields) || null,
        columns: ((x as unknown as { columns?: unknown[] }).columns) || null,
        totals: ((x as unknown as { totals?: unknown[] }).totals) || null,
        maxRows: ((x as unknown as { maxRows?: number }).maxRows) ?? null,
        options: ((x as unknown as { options?: string[] }).options) || null,
        sensitive: x.sensitive === true || x.type === 'secret' || isSensitiveField({ fields: [x] }, x.key),
      })),
    };
  });
  return { count: shapes.length, entries: shapes };
}

/**
 * entry.add-field：在条目内添加**扩展字段**。
 * v15：结构就长在这一条上，没有「模板字典」可写；--value 顺手给初值。
 * v16：key 由系统生成（哈希）；用户只给名称（--name，兼容旧写法 --label）。
 */
export async function addEntryField(ref: unknown, ctx: {
  key?: unknown; name?: unknown; label?: unknown; type?: unknown; group?: unknown; value?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const name = String(ctx.name ?? ctx.label ?? '').trim();
  if (!name) throw badInput('用法: nx-sk entry add-field <条目> --name <字段名称>');
  // 旧名 debug 归一为 reference（#124）
  const type = canonicalFieldType(ctx.type || 'text');
  if (!(FIELD_TYPES as readonly string[]).includes(type)) {
    throw badInput(`未知字段类型 "${type}"（可用: ${FIELD_TYPES.join(', ')}）`);
  }
  const store = await loadStore();
  const target = resolveEntryOr(store, ref);
  // v16：key 由系统生成，哈希里混入**解析后的条目 id**（ref 可能是标题）。
  const key = newFieldKey(target.id);
  const rows = entryStructures(store).get(target.id) || [];
  if (rows.some((r) => String(r.label) === name && r.kind !== 'container')) {
    throw conflict(`条目已有叫「${name}」的字段——直接写值即可：nx-sk entry update ${target.id} --set ${name}=值`);
  }
  const groupIds = rows.filter((r) => r.kind === 'container').map((r) => r.key);
  const group = String(ctx.group ?? '').trim() || groupIds[0] || '';
  if (group && !groupIds.includes(group)) {
    throw badInput(`条目没有容器「${group}」（可用: ${groupIds.join(', ') || '无'}）`);
  }
  const def = { key, label: name, type } as unknown as FieldDef;
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: target.id, wouldAddField: { ...def, group: group || undefined }, group, wouldSetValue: ctx.value !== undefined && ctx.value !== '' };
  }
  await upsertEntryFields(target.id, [def]);
  // 归属：新行默认在根；选了容器就走结构树 move（与拖拽同一入口）。
  if (group) {
    const { moveEntryBlock } = await import('./blocks.ts');
    await moveEntryBlock(target.id, { key, to: group });
  }
  const hasInitial = ctx.value !== undefined && ctx.value !== '';
  if (hasInitial) await updateEntry(target.id, { set: { [name]: ctx.value } });
  const got = await getEntry(target.id);
  return { ...got, addedField: { ...def, group: group || undefined }, group, valueSet: hasInitial };
}

export function renderEntryAddField(d: Awaited<ReturnType<typeof addEntryField>>) {
  if ((d as { status?: string }).status === 'skipped') {
    const w = (d as unknown as { wouldAddField: FieldDef }).wouldAddField;
    return `试运行（未落盘）：将给条目 ${String((d as unknown as { entry: string }).entry)} 添加扩展字段「${w.label}」· 类型 ${w.type}${(d as { group?: string }).group ? ` · 容器 ${String((d as { group?: string }).group)}` : ''}${(d as unknown as { wouldSetValue: boolean }).wouldSetValue ? ' · 带初值' : ''}`;
  }
  const got = d as Awaited<ReturnType<typeof getEntry>> & { addedField: FieldDef; valueSet: boolean; group?: string };
  return `已添加扩展字段「${got.addedField.label}」· 类型 ${got.addedField.type}${got.group ? ` · 容器 ${got.group}` : ''}${got.valueSet ? ' · 已写入初值' : ''}\n${renderEntryGet(got)}`;
}

/**
 * 在**条目自身结构行**里定位一行。key 精确优先、其次 label。
 * 与 resolveOwnRow 同一口径——**含脱离行**（restore 要用它找到藏着的行）。
 */
function findOwnRow(rows: EntryFieldView[], rawKey: unknown): EntryFieldView | null {
  const key = String(rawKey ?? '').trim();
  const byKey = rows.filter((r) => r.key === key);
  if (byKey.length) return byKey[0];
  const byLabel = rows.filter((r) => String(r.label ?? '') === key);
  if (byLabel.length > 1) {
    throw conflict(`字段定位「${key}」在条目自身结构里有 ${byLabel.length} 行命中（${byLabel.map((r) => r.id).join(', ')}），请用键名精确指定`);
  }
  return byLabel[0] || null;
}

/**
 * entry.remove-field：条目级字段移除。
 *
 * 三种语义：
 *   - 扩展行（meta.origin='extension'）→ **硬删** entry_fields 行，值一并消失。
 *   - 结构行 → **脱离（detach）**：行保留、meta 记 detached=1；不再渲染/序列化/计完整度，
 *     值仍住在 field_data，--restore 即回。
 *   - 内置 source 袋不许删。
 */
export async function removeEntryField(ref: unknown, ctx: {
  key?: unknown; restore?: boolean; 'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  const rows = entryStructures(store).get(target.id) || [];
  const row = findOwnRow(rows, ctx.key);
  if (!row) {
    throw notFound(`条目「${target.title || target.id}」没有字段: ${String(ctx.key ?? '').trim()}`
      + `（看现有字段: nx-sk entry get ${target.id}；已脱离的用 --restore 恢复）`);
  }
  if (row.key === SOURCE_FIELD.key) {
    throw badInput(`「${SOURCE_FIELD.label}」是每个条目自带的内置字段，不给移除。`);
  }
  const detached = isDetachedField(row);
  const kind: 'structure' | 'extension' = isExtensionField(row) ? 'extension' : 'structure';
  const field = { key: row.key, label: row.label || row.key, kind };

  if (ctx.restore) {
    if (!detached) throw badInput(`字段「${field.label}」没有被从本条目移除过，无需恢复`);
    if (ctx['dry-run']) return { status: 'skipped', dryRun: true, entry: target.id, wouldRestore: field };
    const changed = await detachEntryField(target.id, row.id, false);
    if (!changed) throw notFound(`找不到条目结构行: ${row.id}`);
    const got = await getEntry(target.id);
    return { ...got, restored: true, field };
  }
  if (detached) {
    throw conflict(`字段「${field.label}」已从本条目移除（条目「更多 → 恢复已移除字段」或 entry remove-field --restore 可找回，值还在）`);
  }
  if (ctx['dry-run']) return { status: 'skipped', dryRun: true, entry: target.id, wouldRemove: field };
  if (kind === 'extension') {
    const changed = await removeEntryFieldRow(target.id, row.id);
    if (!changed) throw notFound(`找不到条目结构行: ${row.id}`);
    const got = await getEntry(target.id);
    return { ...got, removed: true, field };
  }
  const changed = await detachEntryField(target.id, row.id, true);
  if (!changed) throw notFound(`找不到条目结构行: ${row.id}`);
  const got = await getEntry(target.id);
  return { ...got, detached: true, field };
}

export function renderEntryRemoveField(d: Awaited<ReturnType<typeof removeEntryField>>) {
  const x = d as unknown as {
    status?: string; id?: string; entry?: string; field?: { key: string; label: string; kind: string };
    wouldRemove?: { key: string; label: string; kind: string }; wouldRestore?: { key: string; label: string; kind: string };
    removed?: boolean; detached?: boolean; restored?: boolean;
  };
  if (x.status === 'skipped') {
    const w = x.wouldRemove || x.wouldRestore;
    const act = x.wouldRestore ? '恢复' : (w?.kind === 'extension' ? '硬删（值一并删除，不可恢复）' : '从本条目脱离（值保留，可 --restore）');
    return `试运行（未落盘）：将${act}条目 ${String(x.entry)} 的字段「${w?.label}」`;
  }
  const head = x.restored
    ? `已恢复字段「${x.field?.label}」到本条目，值原样回来`
    : x.removed
      ? `已删除扩展字段「${x.field?.label}」——行与值一并删除，不可恢复`
      : `已从本条目移除字段「${x.field?.label}」——值仍保留，用 nx-sk entry remove-field ${x.id} --key "${x.field?.label}" --restore 找回`;
  return `${head}\n${renderEntryGet(d as unknown as Awaited<ReturnType<typeof getEntry>>)}`;
}

/**
 * entry.field-update：改条目结构行的**属性**，不动值。
 *
 * v16：属性只剩「名称」一个（key 是系统哈希，不给改）；原来的一句话描述（hint）
 * 退役成**评论**——`--comment "..."` 追加一条到 meta.comments，历史留着不覆盖。
 */
export async function updateEntryFieldDef(ref: unknown, ctx: {
  key?: unknown; label?: unknown; name?: unknown; comment?: unknown; 'dry-run'?: boolean;
} = {}) {
  const rawName = ctx.name ?? ctx.label;
  const label = rawName === undefined ? undefined : String(rawName).trim();
  const comment = ctx.comment === undefined ? undefined : String(ctx.comment).trim();
  if (label === undefined && comment === undefined) {
    throw badInput('没有要改的属性：给 --name（名称）或 --comment（追加一条评论）');
  }
  if (label !== undefined && !label) throw badInput('--name 不能为空');
  if (comment !== undefined && !comment) throw badInput('--comment 不能为空');
  const store = await loadStore();
  const target = resolveEntryOr(store, ref);
  const rows = entryStructures(store).get(target.id) || [];
  const row = findOwnRow(rows, ctx.key);
  if (!row) {
    throw notFound(`条目「${target.title || target.id}」没有字段: ${String(ctx.key ?? '').trim()}`);
  }
  if (row.key === SOURCE_FIELD.key) {
    throw badInput(`「${SOURCE_FIELD.label}」是每个条目自带的内置字段，不给改属性。`);
  }
  if (isDetachedField(row)) {
    throw conflict(`字段「${row.label || row.key}」已从本条目移除——先恢复（entry remove-field --restore）再改属性`);
  }
  const before = { key: row.key, label: row.label || row.key };
  const after = { key: row.key, label: label ?? before.label };
  const unchanged = before.label === after.label && comment === undefined;
  if (unchanged) {
    return { status: 'skipped', reason: 'unchanged', entry: target.id, field: after };
  }
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, entry: target.id, before, wouldUpdate: after,
      ...(comment !== undefined ? { wouldComment: comment } : {}),
    };
  }
  if (label !== undefined) {
    const changed = await updateEntryFieldRow(target.id, row.id, { label });
    if (!changed) throw notFound(`找不到条目结构行: ${row.id}`);
  }
  if (comment !== undefined) {
    const added = await appendFieldCommentRow(target.id, row.id, {
      id: `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      text: comment,
      at: new Date().toISOString(),
    });
    if (!added) throw notFound(`找不到条目结构行: ${row.id}`);
  }
  const got = await getEntry(target.id);
  return { ...got, updated: true, field: after, before, ...(comment !== undefined ? { commentAdded: comment } : {}) };
}

// —— 表格字段（table）的现值 ——

export function renderEntryUpdateField(d: Awaited<ReturnType<typeof updateEntryFieldDef>>) {
  const x = d as unknown as {
    status?: string; reason?: string; dryRun?: boolean; entry?: string;
    field?: { key: string; label: string };
    before?: { key: string; label: string };
    wouldUpdate?: { key: string; label: string };
    wouldComment?: string; commentAdded?: string;
  };
  if (x.status === 'skipped' && x.reason === 'unchanged') {
    return `没有改动：字段「${x.field?.label}」的属性已经是这样`;
  }
  if (x.status === 'skipped') {
    const rename = x.wouldUpdate?.label !== x.before?.label
      ? `把字段「${x.before?.label}」改名为「${x.wouldUpdate?.label}」` : '';
    const note = x.wouldComment !== undefined ? `追加一条评论：「${x.wouldComment}」` : '';
    return `试运行（未落盘）：${[rename, note].filter(Boolean).join('，')}（条目 ${String(x.entry)}）`;
  }
  const did = x.commentAdded !== undefined
    ? `已给字段「${x.field?.label}」追加评论：「${x.commentAdded}」`
    : `已更新字段「${x.field?.label}」的名称（仅本条目）`;
  return `${did}\n${renderEntryGet(d as unknown as Awaited<ReturnType<typeof getEntry>>)}`;
}

export async function getTable(ref: unknown, { field, mask }: { field?: unknown; mask?: boolean } = {}) {
  const store = await loadStore();
  const entry = resolveEntryOr(store, ref);
  const structures = entryStructures(store);
  const ownRows = structures.get(entry.id) || null;
  const defs = defsForEntry(ownRows).filter((f) => f.type === 'table');
  if (!defs.length) {
    throw notFound(`条目「${entry.title}」没有表格字段（table）。现有字段: ${defsForEntry(ownRows).map((f) => `${f.label}(${f.type})`).join('、')}`);
  }
  const wanted = String(field ?? '').trim();
  const def = wanted
    ? (defs.find((f) => f.key === wanted || f.label === wanted) || null)
    : defs[0];
  if (!def) {
    throw notFound(`条目「${entry.title}」没有叫「${wanted}」的表格字段（有: ${defs.map((f) => `${f.label}(${f.key})`).join('、')}）`);
  }
  const decrypt = await sensitiveViewer([entry], structures);
  const serialized = serializeEntry(entry, { mask: !!mask, decrypt, rows: ownRows });
  return {
    id: entry.id,
    title: entry.title,
    field: def.key,
    fieldLabel: def.label,
    mask: !!mask,
    table: computeTable(def, serialized.values[def.key]),
  };
}

export function renderTable(d: Awaited<ReturnType<typeof getTable>>) {
  const t = d.table;
  const head = `${d.title || d.id}（${d.id}）· 表格「${d.fieldLabel}」${d.field} · ${t.count} 行`
    + (t.errorCount ? ` · ${t.errorCount} 处公式错误` : '')
    + (d.mask ? ' · 已打码' : '');
  const totals = t.totals.length
    ? `\n统计行: ${t.totals.map((x) => x.label).join(' / ')}`
    : '';
  const formulas = t.columns.filter((c) => c.computed);
  const fx = formulas.length ? `\n计算列: ${formulas.map((c) => `${c.label} = ${c.formula}`).join('；')}` : '';
  return `${head}\n${renderTableText(t)}${fx}${totals}`;
}

export function renderFields(d: Awaited<ReturnType<typeof fieldDictionary>>) {
  const lines = [`字段字典：${d.count} 个条目`];
  for (const s of d.entries) {
    lines.push('', `【${s.title}】${s.id}　共 ${s.fields.length} 字段`);
    const byKey = new Map(s.fields.map((f) => [f.key, f]));
    const inTree = new Set<string>();
    for (const node of s.structure) {
      const pad = '  '.repeat(node.depth + 1);
      if (node.kind === 'container') {
        inTree.add(node.key);
        lines.push(`${pad}▸ ${node.label || node.key} · ${node.props?.layout === 'row' ? '并列容器' : '容器'}`);
        continue;
      }
      const x = byKey.get(node.key);
      if (!x) continue;
      inTree.add(node.key);
      const cols = Array.isArray(x.columns)
        ? `  列: ${(x.columns as Array<{ label: string; type: string; formula?: string }>).map((c) => `${c.label}[${c.type}${c.formula ? ' 算' : ''}]`).join(' / ')}`
        : '';
      lines.push(`${pad}${x.label}${x.sensitive ? '  [密文]' : ''}${x.options ? `  可选: ${x.options.join(' / ')}` : ''}${cols}`);
    }
    for (const x of s.fields) {
      if (inTree.has(x.key)) continue;
      lines.push(`  · ${x.label}  [扩展字段]`);
    }
  }
  return lines.join('\n');
}