import { cloneStructure, entryStructures, loadStore, mutateStore, upsertEntryFields, type StoreEntry, type EntryFieldView } from '../../core/store.ts';
import { badInput, conflict, notFound } from '../../core/errors.ts';
import { SOURCE_FIELD, isSensitiveField } from '../../core/fields.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import { completeness, displaySensitive, isBlank, serializeEntry } from '../../core/render.ts';
import { newId, nowIso } from '../../core/ids.ts';
import { sensitiveViewer } from '../../core/vault.ts';
import * as att from '../../core/attachments.ts';
import { displayPath } from '../../core/paths.ts';
import { computeTable } from '../../shared/fields/table/index.ts';
import { nextSort, subtreeOf } from '../../core/tree.ts';
import { buildTreeFromDefs, liveRows, rowsToTree, structureView } from '../../shared/structureTree.ts';
import { isDetachedField, isRetiredFieldRow } from '../../core/store-shape.ts';
import { parseCanvasLayout, pruneCanvasLinks } from '../../shared/canvasLayout.ts';
import { addNamespaceId, DEFAULT_NAMESPACE_ID, normalizeNamespaceIds, removeNamespaceId } from '../../shared/model.ts';
import type { FieldDef } from '../../shared/fields/types.ts';
import {
  autoTitle, defsForEntry, isPlainRow, mergeInputs, prepareWrite, resolveEntry, resolveOwnRow,
} from './shared.ts';
import { entryMatchesTags } from './search.ts';

// 条目（entry）：唯一内容节点。字段结构就住在条目自己的 entry_fields 行上。
// 写敏感字段时加密、读时**默认原文**（只有显式 --mask 才打码）——
// 这条边界只在这里实现一次，两端共用。
//
// 写入分两趟：趟 A（异步，在草稿上跑）解析字段、加密敏感值；
// 趟 B（同步，在 mutateStore 事务里）只做赋值。这样加密只发生在事务外。

/** 参数列表归一：数组 / 逗号分隔字符串 / 单值 → 字符串数组（去空、去重保序）。 */
function refList(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : (raw === undefined || raw === null || raw === '' ? [] : String(raw).split(','));
  const out: string[] = [];
  for (const x of list) {
    const s = String(x ?? '').trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export async function listEntries({ q, parent, tag, 'tag-mode': tagMode, 'missing-desc': missingDesc, namespace: nsRef }: {
  q?: unknown; parent?: string; tag?: unknown; 'tag-mode'?: string; 'missing-desc'?: boolean; namespace?: unknown;
} = {}) {
  const store = await loadStore();
  const structures = entryStructures(store);
  let list = store.entries;
  if (nsRef !== undefined && nsRef !== null && nsRef !== '') {
    const { resolveNamespace } = await import('./namespaces.ts');
    const ns = resolveNamespace(store.namespaces || [], nsRef);
    // v21：默认空间是隐式全集（收纳全部条目）；自定义空间 = 它的成员。
    // 一条条目可同时属于多个空间，所以按「成员关系」筛，不是按「归属」筛。
    list = ns.id === DEFAULT_NAMESPACE_ID
      ? list
      : list.filter((e) => (e.namespaceIds || []).includes(ns.id));
  }
  if (tag !== undefined) list = list.filter((e) => entryMatchesTags(e, tag, tagMode === 'all' ? 'all' : 'any'));
  if (parent !== undefined) {
    const pid = parent === '' || parent === 'root' ? null : resolveEntry(store, parent).id;
    list = list.filter((e) => (e.parent ?? null) === pid);
  }
  const decrypt = await sensitiveViewer(list, structures);
  const out: Array<ReturnType<typeof serializeEntry>> = [];
  for (const e of list) {
    const ownRows = structures.get(e.id) || null;
    const item = serializeEntry(e, { decrypt, rows: ownRows });
    if (q) {
      // file 字段值是附件 id（可能挂多个），把解析出的附件名都加进搜索文本。
      const fileNames = defsForEntry(ownRows)
        .filter((f) => f.type === 'file')
        .flatMap((f) => att.fileIdsOf(e.values?.[f.key])
          .map((id) => att.findFileRecord(store, id)?.name || ''));
      const hay = [item.title, ...fileNames, ...(e.tags || []),
        ...Object.values(item.values).map(hayText)]
        .join('\n').toLowerCase();
      if (!hay.includes(String(q).toLowerCase())) continue;
    }
    out.push(item);
  }
  // 任务 #63：desc 是 agent 认条目的标签。`--missing-desc` 专门用来找「还没写说明」的条目。
  const filtered = missingDesc ? out.filter((e) => !e.desc) : out;
  return { count: filtered.length, total: store.entries.length, entries: filtered };
}

/** 搜索文本：行对象（entrylist）与表格文档要摊成 JSON 才能按里面的账号/链接搜到条目。 */
function hayText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => (isPlainRow(x) ? JSON.stringify(x) : String(x))).join(',');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export async function getEntry(ref: unknown, { mask }: { mask?: boolean } = {}) {
  const store = await loadStore();
  const entry = resolveEntry(store, ref);
  const structures = entryStructures(store);
  const ownRows = structures.get(entry.id) || null;
  const decrypt = await sensitiveViewer([entry], structures);
  const serialized = serializeEntry(entry, { mask: !!mask, decrypt, rows: ownRows });
  // 附带附件信息：键 = 附件 id / 文件名，值为名称 / 路径 / 链接。
  const files: Record<string, { id: string; name: string; ext: string; isImage: boolean; path: string; url: string; downloadUrl: string }> = {};
  const putFile = (ref: string | null | undefined) => {
    if (!ref || files[ref]) return;
    const rec = att.findFileRecord(store, ref);
    if (!rec) return;
    const links = att.fileLinks(rec);
    files[ref] = {
      id: rec.id, name: rec.name, ext: rec.ext, isImage: att.isImageExt(rec.ext),
      path: displayPath(att.fileRecordAbs(rec)), url: links.url, downloadUrl: links.downloadUrl,
    };
  };
  const defs = defsForEntry(ownRows);
  for (const f of defs) {
    for (const id of behaviorOf(f.type).refs(f, serialized.values[f.key])) putFile(id);
  }
  // 字段类型随读出来：CLI 渲染要知道哪个值是「图文」，才能把 f_xxx 换成文件名/路径。
  const fieldTypes: Record<string, string> = {};
  const entrylistFields: Record<string, Array<{ key: string; label: string; sensitive: boolean }>> = {};
  for (const f of defs) {
    fieldTypes[f.key] = f.type;
    if (f.type === 'entrylist') {
      entrylistFields[f.key] = ((f as unknown as { fields?: Array<{ key: string; label: string; sensitive?: boolean }> }).fields || [])
        .map((s) => ({ key: s.key, label: s.label, sensitive: s.sensitive === true }));
    }
  }
  // 表格的**现值**：计算列与统计行在读的时候现算，不落盘。
  const tables: Record<string, unknown> = {};
  for (const f of defs) {
    if (f.type !== 'table') continue;
    tables[f.key] = computeTable(f, serialized.values[f.key]);
  }
  // 条目自己的结构行就是一棵树；没有行的旧条目至少给内置 source 一块。
  const entryTree = ownRows && ownRows.length
    ? rowsToTree(ownRows)
    : buildTreeFromDefs([SOURCE_FIELD] as unknown as FieldDef[]);
  const treeParent = new Map<string, string | null>();
  for (const r of liveRows(entryTree)) treeParent.set(r.key, r.parent);
  const groups = liveRows(entryTree)
    .filter((r) => r.kind === 'container')
    .map((r) => ({
      id: r.key,
      title: String(r.props.title || r.label || r.key),
      parent: treeParent.get(r.key) ?? null,
    }));
  const entryDefs = defs.map((f) => ({
    ...f,
    group: treeParent.get(f.key) || undefined,
  }));
  return {
    ...serialized,
    parent: entry.parent ?? null,
    sort: entry.sort ?? 0,
    fields: entryDefs,
    entryFields: entryDefs,
    groups,
    structure: structureView(entryTree),
    mask: !!mask, files, fieldTypes, entrylistFields, tables,
  };
}

export async function addEntry({ from, parent, title, desc, set, data, tags, viewMode, 'view-mode': viewModeKebab, namespace: nsRef, namespaces: nsRefs, draft, 'dry-run': dryRun }: {
  from?: string;
  parent?: string;
  title?: unknown;
  desc?: unknown;
  set?: unknown;
  data?: unknown;
  tags?: unknown;
  viewMode?: unknown;
  'view-mode'?: unknown;
  /** v20 遗留的单值归属参数（已改语义，见下方报错）。 */
  namespace?: unknown;
  /** v21：条目同时属于哪些命名空间（默认空间恒含，可多个）。 */
  namespaces?: unknown;
  /** 草稿：允许空标题、跳过重名检查；面板「新建条目」直接落一条空草稿。 */
  draft?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  const source = from ? resolveEntry(store, from) : null;
  const incoming = mergeInputs(set, data);
  const parentId = parent ? resolveEntry(store, parent).id : null;
  // v21：命名空间不是唯一归属——新条目默认在默认空间（隐式全集），可同时属于多个自定义空间。
  // 绝不制造「不属于任何空间」的条目。
  const { resolveNamespace } = await import('./namespaces.ts');
  if (nsRef !== undefined && nsRef !== null && nsRef !== '') {
    throw badInput(
      '参数 --namespace 已改语义：命名空间不再是条目的唯一归属，没有「归属到某空间」这回事。'
      + '请用 --namespaces <空间,空间>（可多个；默认空间恒含，条目仍在默认空间里）。',
    );
  }
  const wanted = refList(nsRefs).map((r) => resolveNamespace(store.namespaces || [], r).id);
  // 未指定时继承父条目的自定义空间（子条目跟着父），根条目只在默认空间。
  const parentNs = parentId
    ? (store.entries.find((e) => e.id === parentId)?.namespaceIds || []).filter((x) => x !== DEFAULT_NAMESPACE_ID)
    : [];
  const nsIds = normalizeNamespaceIds(wanted.length ? wanted : parentNs);

  const newEntryId = newId('e');
  const { values, newFields } = await prepareWrite({ entryId: newEntryId, ownRows: null, incoming });
  const isDraft = draft === true || draft === 1 || draft === '1';
  const finalTitle = String(title || autoTitle(values) || '').trim();
  if (!finalTitle && !isDraft) {
    throw badInput('无法确定条目名：加 --title <名>，或先填一个文本字段');
  }
  // 标题是定位依据：全库重名会让「按标题定位」二义。草稿允许空标题，跳过重名检查。
  if (finalTitle) {
    const dup = store.entries.find((e) => e.title === finalTitle);
    if (dup) throw conflict(`已有叫「${finalTitle}」的条目（${dup.id}）。要改它就用 entry update，别再加一条。`);
  }

  const givenTags = Array.isArray(tags) ? tags.map(String).map((x) => x.trim()).filter(Boolean) : [];
  const mode: 'card' | 'doc' | 'canvas' = (viewMode ?? viewModeKebab) === 'doc' ? 'doc'
    : (viewMode ?? viewModeKebab) === 'canvas' ? 'canvas' : 'card';
  const entry: StoreEntry = {
    id: newEntryId, title: finalTitle, desc: String(desc ?? '').trim(), tags: givenTags,
    viewMode: mode, namespaceIds: nsIds,
    parent: parentId, sort: nextSort(store, parentId),
    // 从现有条目复制结构时先不写值：克隆会重建行集，早写的数据行会被 CASCADE 带走。
    values: source ? {} : values,
    createdAt: nowIso(), updatedAt: nowIso(),
  };
  if (dryRun) {
    return { status: 'skipped', dryRun: true, wouldCreate: { ...entry, values: maskAll(values, null) }, createdFields: newFields.map((f) => String(f.label || f.key)) };
  }
  await mutateStore((s) => { s.entries.push(entry); });
  // v15：新建条目 = 空白（writeStore 已补内置 source）或从现有条目复制结构（不复制值）。
  if (source) {
    await cloneStructure(source.id, entry.id);
    // 结构克隆完成后再写值（updateEntry 会按目标条目自己的结构解析字段）。
    if (Object.keys(incoming).length) await updateEntry(entry.id, { set: incoming });
  } else if (newFields.length) {
    await upsertEntryFields(entry.id, newFields);
  }

  const after = await loadStore();
  const finalEntry = after.entries.find((x) => x.id === entry.id)!;
  return {
    status: 'ok', created: true, id: entry.id, title: entry.title, desc: entry.desc,
    viewMode: mode, namespaceIds: nsIds, parent: parentId, clonedFrom: source?.id ?? null,
    completeness: completeness(finalEntry, entryStructures(after).get(finalEntry.id)),
    createdFields: newFields.map((f) => String(f.label || f.key)),
  };
}

export async function updateEntry(ref: unknown, patch: Record<string, any> = {}) {
  const dryRun = patch['dry-run'];
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  const incoming = mergeInputs(patch.set, patch.data);
  const unset: string[] = patch.unset || [];
  const ownRows = entryStructures(store).get(target.id) || null;
  // v14：呈现方式（card / doc / canvas）。只认这三个值，别的一律当没传。
  const viewModePatch = patch.viewMode ?? patch['view-mode'];
  if (viewModePatch !== undefined && viewModePatch !== null && viewModePatch !== ''
    && viewModePatch !== 'card' && viewModePatch !== 'doc' && viewModePatch !== 'canvas') {
    throw badInput('呈现方式只能是 card、doc 或 canvas');
  }
  const nextViewMode: 'card' | 'doc' | 'canvas' | undefined = viewModePatch === 'doc' ? 'doc'
    : viewModePatch === 'canvas' ? 'canvas' : viewModePatch === 'card' ? 'card' : undefined;
  // 任务 #87：画布布局（节点坐标 / 块间链接 / 摄像机）随条目持久化到 entries.ext.canvas。
  const canvasPatch = patch.canvas;
  const nextCanvas = canvasPatch !== undefined && canvasPatch !== null
    ? parseCanvasLayout(canvasPatch)
    : undefined;
  // v21：命名空间的**成员关系**增删（PATCH 语义：只改传入的）。
  // v20 的单值 `namespace`（唯一归属）已退役——显式报错并给新参数名，
  // 绝不留一个静默失效的旧参数（HTTP body 里多余的键会被 applySpec 悄悄丢掉）。
  const legacyNsMsg = '参数 --namespace 已改语义：命名空间不再是条目的唯一归属。'
    + '请用 --add-namespace <空间>（加入为成员）或 --remove-namespace <空间>（移出该空间；默认空间收纳全部条目，移不出去）。';
  if (patch.namespace !== undefined && patch.namespace !== null && patch.namespace !== '') {
    throw badInput(legacyNsMsg);
  }
  if (patch.namespaceId !== undefined && patch.namespaceId !== null && patch.namespaceId !== '') {
    throw badInput(legacyNsMsg);
  }
  const { resolveNamespace } = await import('./namespaces.ts');
  const nsList = store.namespaces || [];
  const addNs = refList(patch['add-namespace']).map((r) => resolveNamespace(nsList, r).id);
  const removeNs = refList(patch['remove-namespace']).map((r) => resolveNamespace(nsList, r).id);
  for (const id of removeNs) {
    if (id === DEFAULT_NAMESPACE_ID) {
      throw badInput('默认空间收纳全部条目，不能把条目移出默认空间');
    }
  }

  const changedKeys = [...Object.keys(incoming), ...unset.map((k) => `-${k}`)];
  if (!changedKeys.length && patch.title === undefined && patch.tags === undefined
    && patch.desc === undefined && nextViewMode === undefined && nextCanvas === undefined
    && !addNs.length && !removeNs.length) {
    throw badInput('没有要改的内容：用 --set 字段=值 / --data @file.json / --unset 字段 / --title / --desc / --view-mode / --canvas / --add-namespace / --remove-namespace / --tags');
  }
  const unsetKeys: string[] = [];
  for (const k of unset) {
    const def = resolveOwnRow(ownRows, k);
    if (!def) throw notFound(`条目「${target.title || target.id}」没有字段: ${k}`);
    unsetKeys.push(def.key);
  }

  const { values, newFields } = await prepareWrite({
    entryId: target.id, ownRows, currentValues: target.values, incoming,
  });

  if (dryRun) {
    return {
      status: 'skipped', dryRun: true,
      wouldChange: {
        id: target.id, fields: Object.keys(values), unset: unsetKeys,
        title: patch.title, tags: patch.tags, newFields: newFields.map((f) => String(f.label || f.key)),
        addNamespaces: addNs, removeNamespaces: removeNs,
      },
    };
  }

  // 标题是定位依据：全库重名会让「按标题定位」二义。
  if (patch.title !== undefined && String(patch.title) !== target.title) {
    const dup = store.entries.find((e) => e.id !== target.id && e.title === String(patch.title));
    if (dup) throw conflict(`已有叫「${patch.title}」的条目（${dup.id}）；先合并或删掉那一条。`);
  }

  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === target.id)!;
    for (const [k, v] of Object.entries(values)) e.values[k] = v;
    for (const k of unsetKeys) e.values[k] = null;
    if (patch.title !== undefined) e.title = String(patch.title);
    if (patch.desc !== undefined) e.desc = String(patch.desc ?? '').trim();
    if (nextViewMode !== undefined) e.viewMode = nextViewMode;
    if (addNs.length || removeNs.length) {
      let ids = e.namespaceIds || [];
      for (const id of addNs) ids = addNamespaceId(ids, id);
      for (const id of removeNs) ids = removeNamespaceId(ids, id);
      e.namespaceIds = ids;
    }
    if (nextCanvas !== undefined) {
      const liveKeys = new Set((ownRows || [])
        .filter((r) => !isDetachedField(r) && !isRetiredFieldRow(r))
        .map((r) => r.key));
      const clean = pruneCanvasLinks(nextCanvas, liveKeys);
      const ext = e.ext && typeof e.ext === 'object' && !Array.isArray(e.ext)
        ? { ...(e.ext as Record<string, unknown>) } : {};
      ext.canvas = clean;
      e.ext = ext;
    }
    if (Array.isArray(patch.tags)) {
      e.tags = [...new Set(patch.tags.map(String).map((x) => x.trim()).filter(Boolean))];
    }
    e.updatedAt = nowIso();
  });
  if (newFields.length) await upsertEntryFields(target.id, newFields);

  const after = await loadStore();
  const finalEntry = after.entries.find((x) => x.id === target.id)!;
  return {
    status: 'ok', id: finalEntry.id, title: finalEntry.title, desc: finalEntry.desc,
    namespaceIds: finalEntry.namespaceIds,
    namespaces: (finalEntry.namespaceIds || []).map((id) => nsList.find((n) => n.id === id)?.name || id),
    viewMode: finalEntry.viewMode === 'doc' ? 'doc' : finalEntry.viewMode === 'canvas' ? 'canvas' : 'card',
    canvas: parseCanvasLayout((finalEntry.ext as Record<string, unknown> | undefined)?.canvas),
    // 报**名称**（key 是内部哈希，人不认）；改动清单也按名称。
    changed: [...Object.keys(values).map((k) => nameOfKey(ownRows, k)), ...unsetKeys.map((k) => `-${nameOfKey(ownRows, k)}`), ...(nextViewMode ? ['viewMode'] : []), ...(nextCanvas ? ['canvas'] : []),
    ...addNs.map((id) => `加入空间「${nsList.find((n) => n.id === id)?.name || id}」`),
    ...removeNs.map((id) => `移出空间「${nsList.find((n) => n.id === id)?.name || id}」`)],
    newFields: newFields.map((f) => String(f.label || f.key)),
    completeness: completeness(finalEntry, entryStructures(after).get(finalEntry.id)),
  };
}

/** 把哈希 key 翻成名称（结构行里找不到就原样返回）——人读输出用。 */
function nameOfKey(rows: EntryFieldView[] | null | undefined, key: string): string {
  const row = (rows || []).find((r) => r.key === key);
  return row ? String(row.label || key) : key;
}

export async function removeEntry(ref: unknown, { 'dry-run': dryRun }: { 'dry-run'?: boolean } = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref);
  // 文件夹语义：删一个有子条目的条目，等于删整棵子树。
  const doomed = subtreeOf(store, target.id).map((e) => e.id);
  if (dryRun) {
    return {
      status: 'skipped', dryRun: true,
      wouldRemove: { id: target.id, title: target.title, entries: doomed.length, ids: doomed },
    };
  }
  await mutateStore((s) => { s.entries = s.entries.filter((e) => !doomed.includes(e.id)); });
  return {
    status: 'ok',
    removed: { id: target.id, title: target.title, entries: doomed.length },
  };
}

function maskAll(values: Record<string, unknown>, defs: FieldDef[] | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const owner = { fields: defs || [] };
  for (const [k, v] of Object.entries(values)) {
    out[k] = defs && isSensitiveField(owner, k) ? displaySensitive(v, { mask: false }) : v;
  }
  return out;
}

// —— CLI 人读渲染 ——
export function renderEntryList(d: Awaited<ReturnType<typeof listEntries>>) {
  const lines = [`${d.count} 条 / 共 ${d.total} 条`];
  for (const e of d.entries) {
    lines.push(`  ${e.id}  ${(e.title || '（无名）').padEnd(16)} ${String(e.completeness.ratio).padStart(3)}% 完整度`);
    if (e.desc) lines.push(`      ${e.desc}`);
    const missing = e.missing.slice(0, 6).map((m) => m.label).join('、');
    if (missing) lines.push(`      未填: ${missing}${e.missing.length > 6 ? ` 等 ${e.missing.length} 项` : ''}`);
    const skipped = (e.excluded || []).filter((m) => isBlank(e.values?.[m.key]));
    if (skipped.length) {
      lines.push(`      不填: ${skipped.map((m) => m.label).join('、')}（主动跳过，不计入完整度）`);
    }
  }
  lines.push('', '看全部字段: nx-sk entry get <id> --json');
  return lines.join('\n');
}

/**
 * 一个字段值渲染成几行文本。
 */
function valueLines(d: Awaited<ReturnType<typeof getEntry>>, v: unknown, key: string): string[] {
  const type = d.fieldTypes?.[key];
  const files = (d.files || {}) as Record<string, { name: string; path: string }>;
  const asFile = (x: unknown) => (files[String(x)] ? `${files[String(x)].name}　${files[String(x)].path}` : null);
  if (Array.isArray(v) && v.length && v.every((x) => asFile(x))) return v.map(asFile) as string[];
  const one = asFile(v);
  if (one) return [one];
  const formatted = behaviorOf(type).format({ key, type }, v, { files: d.files, entryFields: d.entrylistFields, tables: d.tables });
  if (formatted) return formatted;
  if (Array.isArray(v) && v.length && v.every(isPlainRow)) {
    const subs = d.entrylistFields?.[key] || [];
    const labelOf = (k: string) => subs.find((s) => s.key === k)?.label || k;
    return v.map((row, i) => Object.entries(row)
      .filter(([, x]) => !isBlank(x))
      .map(([k2, x]) => `${labelOf(k2)}=${x}`)
      .join(' · ') || `第 ${i + 1} 行（空）`);
  }
  if (Array.isArray(v)) return [v.join('、')];
  if (typeof v === 'boolean') return [v ? '是' : '否'];
  const s = String(v);
  return s.includes('\n') ? s.split('\n') : [s];
}

export function renderEntryGet(d: Awaited<ReturnType<typeof getEntry>>) {
  const c = d.completeness || ({} as { filled: number; total: number; ratio: number });
  const skipped = (d.excluded || []).filter((m) => isBlank(d.values?.[m.key]));
  // v16：key 是系统哈希，只在 JSON 里给程序用；人读输出一律显示**名称**。
  const nameOf = new Map((d.fields || []).map((f) => [String(f.key), String(f.label || f.key)]));
  const lines = [
    `${d.title || d.id}（${d.id}）· 完整度 ${c.filled}/${c.total} = ${c.ratio}%`
    + (d.parent ? ` · 父级 ${d.parent}` : ' · 根')
    + (skipped.length ? ` · 另有 ${skipped.length} 项已标不填` : '')
    + `${d.mask ? ' · 已打码' : ''}`,
  ];
  if (d.desc) lines.push(`  ${d.desc}`);
  for (const [k, v] of Object.entries(d.values)) {
    if (v === null) continue;
    const rendered = valueLines(d, v, k);
    const name = nameOf.get(k) || k;
    lines.push(`  ${name.padEnd(24)} ${rendered[0]}`);
    for (const extra of rendered.slice(1)) lines.push(`  ${' '.repeat(24)} ${extra}`);
  }
  if (d.missing.length) {
    lines.push('', `未填（${d.missing.length}）: ${d.missing.map((m) => m.label).join('、')}`);
  }
  if (skipped.length) {
    lines.push('', `不填（${skipped.length}）· 主动跳过、不计入完整度: `
      + skipped.map((m) => `${m.label}（${m.fillLabel || m.fill}）`).join('、'));
  }
  return lines.join('\n');
}

/**
 * 批量删条目 —— 面板上「勾一堆条目按删除」的后端。
 */
export async function removeMany(refs: unknown, { 'dry-run': dryRun }: { 'dry-run'?: boolean } = {}) {
  const list = (Array.isArray(refs) ? refs : String(refs ?? '').split(','))
    .map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!list.length) throw badInput('没有要删的条目（把 id 用逗号分隔，或重复传参）');

  const store = await loadStore();
  const ids = new Set<string>();
  const removed: Array<{ id: string; title: string }> = [];
  const missing: string[] = [];
  for (const ref of list) {
    let e: StoreEntry | null = null;
    try {
      e = resolveEntry(store, ref);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'NOT_FOUND' && code !== 'CONFLICT') throw err;
      e = null;
    }
    if (!e) { missing.push(ref); continue; }
    if (ids.has(e.id)) continue;
    ids.add(e.id);
    removed.push({ id: e.id, title: e.title });
  }
  if (!ids.size) throw notFound(`这些条目都不存在: ${list.join(', ')}`);

  if (dryRun) {
    return { status: 'skipped', dryRun: true, wouldRemove: removed, count: removed.length, missing };
  }
  await mutateStore((s) => {
    const doomed = new Set<string>(ids);
    for (const id of ids) for (const x of subtreeOf(s, id)) doomed.add(x.id);
    s.entries = s.entries.filter((e) => !doomed.has(e.id));
  });
  return { status: missing.length ? 'partial' : 'ok', removed, count: removed.length, missing };
}

/** renderEntryRemoveMany 的入参：remove-many 的落盘 / 试运行两种结果。 */
interface EntryRemoveManyView {
  status?: string;
  count?: number;
  removed?: Array<{ id: string; title: string }>;
  wouldRemove?: Array<{ id: string; title: string }>;
  missing?: string[];
}

export function renderEntryRemoveMany(d: EntryRemoveManyView) {
  const list = d.removed || d.wouldRemove || [];
  const lines = [d.status === 'skipped'
    ? `试运行（未落盘）：将删除 ${d.count} 条条目`
    : `已删除 ${d.count} 条条目`];
  for (const e of list.slice(0, 20)) lines.push(`  ${e.title || '（无名）'}（${e.id}）`);
  if (list.length > 20) lines.push(`  …另有 ${list.length - 20} 条`);
  if (d.missing?.length) lines.push(`未找到（已跳过）: ${d.missing.join('、')}`);
  return lines.join('\n');
}

/** renderEntryChange 的入参：entry add/update/remove 三种结果共用的读侧形状。 */
interface EntryChangeView {
  status?: string;
  wouldCreate?: unknown;
  wouldChange?: unknown;
  wouldRemove?: unknown;
  created?: boolean;
  title?: string;
  id?: string;
  completeness?: { filled: number; total: number; ratio: number };
  createdFields?: string[];
  newFields?: string[];
  changed?: string[];
  removed?: { id: string; title: string };
}

export function renderEntryChange(d: EntryChangeView) {
  if (d.status === 'skipped') return `试运行（未落盘）：${JSON.stringify(d.wouldCreate || d.wouldChange || d.wouldRemove)}`;
  if (d.removed) return `已删除条目 ${d.removed.id}（${d.removed.title}）`;
  const c = d.completeness!;
  if (d.created) {
    return `已创建条目 ${d.title}（${d.id}）· 完整度 ${c.filled}/${c.total} = ${c.ratio}%`
      + (d.createdFields?.length ? `\n新增字段: ${d.createdFields.join(', ')}` : '');
  }
  const extra = d.newFields?.length ? `\n新增字段: ${d.newFields.join(', ')}` : '';
  return `已更新条目 ${d.title}（${d.id}）· 改动 ${(d.changed || []).join(', ')} · 完整度 ${c.filled}/${c.total} = ${c.ratio}%${extra}`;
}