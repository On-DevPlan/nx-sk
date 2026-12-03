import { entryStructures, loadStore, mutateStore, upsertEntryFields, type EntryFieldView, type StoreEntry, type StoreTemplate } from '../../core/store.ts';
import { badInput, conflict, notFound } from '../../core/errors.ts';
import { isSensitiveField } from '../../core/fields.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import { completeness, displaySensitive, isBlank, serializeEntry } from '../../core/render.ts';
import { newId, nowIso } from '../../core/ids.ts';
import { sensitiveViewer } from '../../core/vault.ts';
import * as att from '../../core/attachments.ts';
import { displayPath } from '../../core/paths.ts';
import { computeTable } from '../../shared/fields/table/index.ts';
import { BLANK_TEMPLATE_ID } from '../../shared/tree.ts';
import { nextSort, subtreeOf } from '../../core/tree.ts';
import { FLAT_SECTION_ID, isGroupDef, structureOf } from '../../shared/fields/structure.ts';
import { groupsForLayout, reconcileLayout, sanitizeLayout } from '../../shared/blockLayout.ts';
import { EXT_DOC_VERSION, extOrderFromLayout, sanitizeExtDoc } from '../../shared/entryExt.ts';
import type { FieldDef } from '../../shared/fields/types.ts';
import {
  autoTitle, defsForEntry, isPlainRow, mergeInputs, mustFindTemplate,
  prepareValue, prepareWrite, resolveEntry, resolveEntryOr, resolveFieldDef, resolveOwnRow,
} from './shared.ts';
import { entryMatchesTags } from './search.ts';

// 条目（entry）：条目模板下的一条记录。
// 写敏感字段时加密、读时**默认原文**（只有显式 --mask 才打码）——
// 这条边界只在这里实现一次，两端共用。
//
// 写入分两趟：趟 A（异步，在草稿 template 上跑）解析字段、加密敏感值；
// 趟 B（同步，在 mutateStore 事务里）只做赋值。这样加密只发生在事务外，
// 事务里没有 await，也就没有「改了一半又抛错」的中间态。
//
// schema v3（写时复制）：字段解析顺序 = 条目自身结构行 → 条目模板字典 → quickAdd 推断。
// quickAdd **不再登记进字典**——推断出的 def 只用于封装本次值，
// 写后由 upsertEntryFields 把条目自身的占位行归正（type/label/spec）。

export async function listEntries({ template, q, parent, tag, 'tag-mode': tagMode, 'missing-desc': missingDesc }: { template?: string; q?: unknown; parent?: string; tag?: unknown; 'tag-mode'?: string; 'missing-desc'?: boolean } = {}) {
  const store = await loadStore();
  const structures = entryStructures(store);
  let list = store.entries;
  if (template) list = list.filter((e) => e.template === mustFindTemplate(store, template).id);
  if (tag !== undefined) list = list.filter((e) => entryMatchesTags(e, tag, tagMode === 'all' ? 'all' : 'any'));
  if (parent !== undefined) {
    const pid = parent === '' || parent === 'root' ? null : resolveEntry(store, parent).id;
    list = list.filter((e) => (e.parent ?? null) === pid);
  }
  const viewers = new Map<string, Awaited<ReturnType<typeof sensitiveViewer>>>();
  const out: Array<ReturnType<typeof serializeEntry> & { templateTitle: string }> = [];
  for (const e of list) {
    // 模板只记录出身：模板被删了，条目照样要读得出来（按 blank 模板 + 自身结构行）。
    const sec = store.templates.find((s) => s.id === e.template)
      || store.templates.find((s) => s.blank || s.id === BLANK_TEMPLATE_ID);
    if (!sec) continue;
    if (!viewers.has(sec.id)) viewers.set(sec.id, await sensitiveViewer(sec, list.filter((x) => x.template === sec.id), structures));
    const ownRows = structures.get(e.id) || null;
    const item = serializeEntry(sec, e, { decrypt: viewers.get(sec.id), ownRows });
    if (q) {
      // file 字段值是附件 id（可能挂多个），把解析出的附件名都加进搜索文本，
      // 才能按「简历/成绩单」搜到条目
      const fileNames = defsForEntry(sec, ownRows)
        .filter((f) => f.type === 'file')
        .flatMap((f) => att.fileIdsOf(e.values?.[f.key])
          .map((id) => att.findFileRecord(store, id)?.name || ''));
      const hay = [item.title, sec.title, ...fileNames,
        ...Object.values(item.values).map(hayText)]
        .join('\n').toLowerCase();
      if (!hay.includes(String(q).toLowerCase())) continue;
    }
    out.push({ ...item, templateTitle: sec.title });
  }
  // 任务 #63：desc 是 agent 认条目的标签。`--missing-desc` 专门用来找「还没写说明」的条目，
  // 让「给每条补 desc」这件事有可执行的入口，而不是靠人全量翻一遍。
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

export async function getEntry(ref: unknown, { mask, template }: { mask?: boolean; template?: string } = {}) {
  const store = await loadStore();
  const entry = resolveEntryOr(store, ref, template);
  // 模板只记录出身（0.43）：模板删掉/改 id 之后，条目仍按空白模板 + 自身结构行读。
  const sec = store.templates.find((s) => s.id === entry.template)
    || store.templates.find((s) => s.blank || s.id === BLANK_TEMPLATE_ID);
  if (!sec) throw notFound(`条目 ${entry.id} 指向的条目模板已不存在，而且库里没有空白模板: ${entry.template}`);
  const structures = entryStructures(store);
  const ownRows = structures.get(entry.id) || null;
  const decrypt = await sensitiveViewer(sec, [entry], structures);
  const serialized = serializeEntry(sec, entry, { mask: !!mask, decrypt, ownRows });
  // 附带附件信息：键 = 附件 id / 文件名，值为名称 / 路径 / 链接。
  // 两个来源：`file` 字段挂的附件，以及**图文字段正文里内嵌的图片**（`![说明](f_x)`）——
  // 后者不进来的话，`entry get` 只能打印一串 f_xxx，而人/agent 要的是「这份文件在磁盘哪」。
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
  // 附件引用由各类型的 `refs` 决定：file 的 id 列表 + md 正文图片 + 资料袋里的 file item。
  // 这里的口径是「谁引用了它」（与 attachments.fileReferences 一致）：资料袋 text 正文里
  // 内嵌的图不算——既有行为，P2 不改；导出打包才算（见 transfer.referencedFileIds）。
  const defs = defsForEntry(sec, ownRows);
  for (const f of defs) {
    for (const id of behaviorOf(f.type).refs(f, serialized.values[f.key])) putFile(id);
  }
  // 字段类型随读出来：CLI 渲染要知道哪个值是「图文」，才能把 f_xxx 换成文件名/路径；
  // 结构清单还要带**列定义**（entryFields），渲染行时才知道每个键的人读标签
  const fieldTypes: Record<string, string> = {};
  const entrylistFields: Record<string, Array<{ key: string; label: string; sensitive: boolean }>> = {};
  for (const f of defs) {
    fieldTypes[f.key] = f.type;
    if (f.type === 'entrylist') {
      entrylistFields[f.key] = ((f as unknown as { fields?: Array<{ key: string; label: string; sensitive?: boolean }> }).fields || [])
        .map((s) => ({ key: s.key, label: s.label, sensitive: s.sensitive === true }));
    }
  }
  // 表格的**现值**：计算列与统计行在读的时候现算，不落盘 ——
  // 所以「存的数字」和「算出来的合计」永远同源，不会出现「合计是上个月的值」。
  const tables: Record<string, unknown> = {};
  for (const f of defs) {
    if (f.type !== 'table') continue;
    tables[f.key] = computeTable(f, serialized.values[f.key]);
  }
  // 0.43：模板只是初始化蓝图；读一条条目时，字段结构以**条目自身行**为准。
  // 把 defs + groups 一并下发，面板/CLI 不再依赖「模板 dump 里刚好有这条」。
  const allDefs = ownRows
    ? ownRows.map((r) => r.spec as unknown as FieldDef)
    : sec.fields;
  // 分组清单 = **可渲染的面板**：ext（系统字段）没有块，它那一组因此是空的，不该下发。
  // #69：**未归组**是合法状态（字段直接绑条目；组只是引用它的容器）——
  // entryLayoutGroupsOf 会把没被任何组引用的叶子补一块「未归组」伪面板。
  const allDefsFull = (allDefs.length ? allDefs : sec.fields) as unknown as FieldDef[];
  const layoutGroups = entryLayoutGroupsOf(allDefsFull);
  // 下发的是**声明的组**（平铺区不是组，面板自己从「没有 group 的字段」推出它）。
  const groups = layoutGroups
    .filter((g) => g.id !== FLAT_SECTION_ID)
    .map((g) => ({ id: g.id, title: String(g.title) }));
  const parentOf = structureOf(allDefsFull).parentOf;
  // 字段的归属：声明的组 id，或**没有**（平铺区）。不再给无组字段硬塞一个根组。
  const entryDefs = defsForEntry(sec, ownRows).map((f) => ({
    ...f,
    group: parentOf.get(f.key) || undefined,
  }));
  // ext 字段（系统字段）：**这一条**自己的版式与字段排序。
  // v11：版式与排序住在 entries.ext 列（条目自身属性，不是字段）。
  const extDoc = sanitizeExtDoc((entry as { ext?: unknown }).ext);
  // 有效版式 = 本条目的 ext 版式（没有就用条目模板的默认编排），再按当前字段对齐一次。
  // 面板与 CLI 读到的都是它——所以「这条怎么摆」只有一个答案。
  const layout = reconcileLayout(extDoc?.layout ?? sec.layout, layoutGroups);
  return {
    ...serialized,
    templateTitle: sec.title,
    parent: entry.parent ?? null,
    sort: entry.sort ?? 0,
    fields: entryDefs,
    // 面板按 entryFields 渲染块（含扩展字段）；模板被删/无模板时它就是自身的全部结构。
    entryFields: entryDefs,
    // 声明的组（平铺区不是组：没有 group 的字段就是平铺区，面板自己推）。
    groups,
    // 本条目的扩展元数据（版式 + 顺序）：null = 还没自定义过，用条目模板的默认编排。
    ext: extDoc,
    layout,
    mask: !!mask, files, fieldTypes, entrylistFields, tables,
  };
}

export async function addEntry({ template, parent, title, desc, set, data, tags, 'dry-run': dryRun }: {
  template?: string;
  parent?: string;
  title?: unknown;
  desc?: unknown;
  set?: unknown;
  data?: unknown;
  tags?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const store = await loadStore();
  // 0.43：条目模板只是创建时的初始化蓝图；不给模板就按空白模板建——条目是唯一内容节点。
  const sec = template
    ? mustFindTemplate(store, template)
    : store.templates.find((s) => s.blank || s.id === BLANK_TEMPLATE_ID)
      || mustFindTemplate(store, BLANK_TEMPLATE_ID);
  const incoming = mergeInputs(set, data);
  const parentId = parent ? resolveEntry(store, parent).id : null;
  if (!Object.keys(incoming).length && !title) {
    throw badInput(`至少要给一个字段：--set ${sec.fields[0]?.label || '字段'}=值（可重复），或 --data @file.json`);
  }

  const { values, newFields } = await prepareWrite({ template: sec, incoming });
  // 模板默认值（v3）：字典里 defaultValue 非空、本次没给的键，落默认值。
  // 敏感字段走同一个封装入口（落盘即密文），与显式写入零差别。
  for (const def of sec.fields) {
    const d = def as unknown as Record<string, unknown>;
    if (d.defaultValue === undefined || d.defaultValue === null) continue;
    if (values[def.key] !== undefined) continue;
    values[def.key] = await prepareValue(sec, def, d.defaultValue, undefined);
  }
  const finalTitle = String(title || autoTitle(sec, values) || '').trim();
  if (!finalTitle) {
    throw badInput(`无法确定条目名：加 --title <名>，或先填上「${sec.titleField || '首个字段'}」字段`);
  }
  // 同一模板内重名会让「按标题定位」二义；跨模板可以同名（定位时用 --template 限定）。
  const dup = store.entries.find((e) => e.template === sec.id && e.title === finalTitle);
  if (dup) throw conflict(`条目模板「${sec.title}」里已有叫「${finalTitle}」的条目（${dup.id}）。要改它就用 entry update，别再加一条。`);

  const givenTags = Array.isArray(tags) ? tags.map(String).map((x) => x.trim()).filter(Boolean) : [];
  // 模板默认 tag 跟着条目走；条目自己的 --tags 是追加，不覆盖模板语义。
  const finalTags = [...new Set([...(sec.tags || []), ...givenTags])];
  const entry = {
    id: newId('e'), template: sec.id, title: finalTitle, desc: String(desc ?? '').trim(), tags: finalTags,
    parent: parentId, sort: nextSort(store, parentId),
    values, createdAt: nowIso(), updatedAt: nowIso(),
  };
  if (dryRun) {
    return { status: 'skipped', dryRun: true, wouldCreate: { ...entry, values: maskAll(sec, entry) }, createdFields: newFields.map((f) => f.key) };
  }
  await mutateStore((s) => {
    // v3 写时复制：自动推断的扩展字段**不进字典**——writeStore 会为新条目
    // 实例化全部模板行，并为 values 里字典没有的键落扩展占位行；
    // 占位行的 type/label/spec 由下方 upsertEntryFields 按推断结果归正。
    s.entries.push(entry);
  });
  if (newFields.length) await upsertEntryFields(entry.id, newFields);
  return {
    status: 'ok', created: true, id: entry.id, title: entry.title, desc: entry.desc, template: sec.id,
    parent: parentId,
    completeness: completeness(sec, entry), createdFields: newFields.map((f) => f.key),
  };
}

/**
 * 版式 → ext 文档（entries.ext 列的值）：**这一条**自己的版式 + 由版式推出的字段顺序。
 *
 * 顺序与版式同源（顺序就是「谁在前」）：版式说「块在哪」，顺序说「谁在前」。
 * 两者一起落盘，读的人不必再从坐标反推顺序——窄屏折行时坐标会变，顺序不会。
 * `--clear-layout` 返回 null = 回到条目模板的默认编排。
 */
function buildExtDoc(
  patch: Record<string, any>,
  sec: StoreTemplate,
  ownRows: EntryFieldView[] | null,
  clear: boolean,
): unknown {
  if (clear) return null;
  const l = sanitizeLayout(patch.layout);
  if (!l) {
    throw badInput('--layout 需要版式 JSON 对象：{"mode":"grid|flow","panels":["分组key"],'
      + '"groups":{"分组key":{"collapsed":false,"layouts":{"lg":[{"i":"字段key","x":0,"y":0,"w":6,"h":2}]}}}}');
  }
  // 分组从**条目自身的结构**推（写时复制：条目内加的字段也在自己的组里）。
  // groupsForLayout 会把 ext（系统字段）摘掉——它不是可摆的块，顺序表里不该有它。
  const allDefs = ownRows
    ? ownRows.map((r) => r.spec as unknown as FieldDef)
    : (sec.fields as unknown as FieldDef[]);
  const groups = entryLayoutGroupsOf(allDefs);
  return { v: EXT_DOC_VERSION, layout: l, order: extOrderFromLayout(l, groups), updatedAt: nowIso() };
}

/**
 * 布局分组（版式与顺序的归档桶）：声明的组 + **平铺区**。
 *
 * 平铺区 = 不属于任何组的字段。组是可选的 UI 容器，所以「没有组」是**正常布局**，
 * 不是一种特殊状态——它只是块坐标与顺序的一个归档桶（`FLAT_SECTION_ID`），
 * 面板上不画它的标题。getEntry / buildExtDoc / 字段移组共用同一口径。
 */
export function entryLayoutGroupsOf(
  defs: readonly FieldDef[] | null | undefined,
): Array<{ id: string; title: unknown; fields: Array<{ key: string }> }> {
  const all = Array.isArray(defs) ? [...defs] : [];
  const groups = groupsForLayout({ fields: all }) as Array<{ id: string; title: unknown; fields: Array<{ key: string }> }>;
  const parentOf = structureOf(all).parentOf;
  const loose = all.filter((f) => !isGroupDef(f) && !parentOf.has(String(f.key)));
  if (loose.length) {
    groups.push({ id: FLAT_SECTION_ID, title: '', fields: loose.map((f) => ({ key: String(f.key) })) });
  }
  return groups;
}

export async function updateEntry(ref: unknown, patch: Record<string, any> = {}) {
  // TODO(P4): patch 是 CLI/HTTP 原样传入的键值集合（set/unset/title/tags/...），逐键校验在下方 errors 里
  const dryRun = patch['dry-run'];
  const store = await loadStore();
  const target = resolveEntryOr(store, ref, patch.template);
  const sec = store.templates.find((s) => s.id === target.template)
    || store.templates.find((s) => s.blank || s.id === BLANK_TEMPLATE_ID)
    || mustFindTemplate(store, BLANK_TEMPLATE_ID);
  const incoming = mergeInputs(patch.set, patch.data);
  const unset: string[] = patch.unset || [];
  const ownRows = entryStructures(store).get(target.id) || null;

  // 版式（--layout / --clear-layout）：写进**这一条**的 entries.ext 列。
  // 与字段值两条保存链分开——拖块只写版式，不会把没填完的值一起提交。
  const layoutGiven = patch.layout !== undefined;
  const clearLayout = patch['clear-layout'] === true;
  let extWrite: ReturnType<typeof buildExtDoc> | undefined;
  if (layoutGiven || clearLayout) {
    extWrite = buildExtDoc(patch, sec, ownRows, clearLayout);
  }

  const changedKeys = [...Object.keys(incoming), ...unset.map((k) => `-${k}`)];
  if (!changedKeys.length && extWrite === undefined && patch.title === undefined && patch.tags === undefined && patch.desc === undefined) {
    throw badInput('没有要改的内容：用 --set 字段=值 / --data @file.json / --unset 字段 / --title / --desc / --tags / --layout / --clear-layout');
  }
  // 先把 unset 的字段名解析出来（错别字要在写盘前就报掉）：条目自身行优先，再字典。
  const unsetKeys: string[] = [];
  for (const k of unset) {
    const def = resolveOwnRow(ownRows, k) || resolveFieldDef(sec, k);
    if (!def) throw notFound(`条目模板「${sec.title}」没有字段: ${k}`);
    unsetKeys.push(def.key);
  }

  const { values, newFields } = await prepareWrite({
    template: sec, ownRows, currentValues: target.values, incoming,
  });

  if (dryRun) {
    return {
      status: 'skipped', dryRun: true,
      wouldChange: {
        id: target.id, fields: Object.keys(values), unset: unsetKeys,
        title: patch.title, tags: patch.tags, newFields: newFields.map((f) => f.key),
      },
    };
  }

  // 同一模板内重名会让「按标题定位」二义；跨模板可同名。
  if (patch.title !== undefined && String(patch.title) !== target.title) {
    const dup = store.entries.find((e) => e.id !== target.id && e.template === target.template && e.title === String(patch.title));
    if (dup) throw conflict(`条目模板「${sec.title}」里已有叫「${patch.title}」的了（${dup.id}）；先合并或删掉那一条。`);
  }

  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === target.id)!;
    // v3 写时复制：扩展键不再 push 进字典（见 addEntry 同名注释），
    // 行归正在下方 upsertEntryFields。
    for (const [k, v] of Object.entries(values)) e.values[k] = v;
    for (const k of unsetKeys) e.values[k] = null;
    if (patch.title !== undefined) e.title = String(patch.title);
    // v10：--desc 是清空语义也要能表达：传空串 = 清掉说明。
    if (patch.desc !== undefined) e.desc = String(patch.desc ?? '').trim();
    // v11：版式/排序写 entries.ext 列（null = 清回模板默认编排）
    if (extWrite !== undefined) e.ext = extWrite;
    if (Array.isArray(patch.tags)) {
      e.tags = [...new Set(patch.tags.map(String).map((x) => x.trim()).filter(Boolean))];
    }
    e.updatedAt = nowIso();
  });
  if (newFields.length) await upsertEntryFields(target.id, newFields);

  const after = await loadStore();
  const finalEntry = after.entries.find((x) => x.id === target.id)!;
  const finalSec = after.templates.find((x) => x.id === finalEntry.template)!;
  return {
    status: 'ok', id: finalEntry.id, title: finalEntry.title, desc: finalEntry.desc, template: finalEntry.template,
    // 报**解析后**的字段 key，而不是用户敲的中文标签——调用方/agent 拿它去对比字典
    changed: [...Object.keys(values), ...unsetKeys.map((k) => `-${k}`)],
    // v11：版式/排序写的是 entries.ext 列（不是字段），单独标记改动
    layoutChanged: extWrite !== undefined,
    newFields: newFields.map((f) => f.key),
    completeness: completeness(finalSec, finalEntry, entryStructures(after).get(finalEntry.id)),
  };
}

export async function removeEntry(ref: unknown, { template, 'dry-run': dryRun }: { template?: string; 'dry-run'?: boolean } = {}) {
  const store = await loadStore();
  const target = resolveEntry(store, ref, template);
  // 文件夹语义：删一个有子条目的条目，等于删整棵子树（子条目没有别的父级可挂）。
  const doomed = subtreeOf(store, target.id).map((e) => e.id);
  if (dryRun) {
    return {
      status: 'skipped', dryRun: true,
      wouldRemove: { id: target.id, title: target.title, template: target.template, entries: doomed.length, ids: doomed },
    };
  }
  await mutateStore((s) => { s.entries = s.entries.filter((e) => !doomed.includes(e.id)); });
  return {
    status: 'ok',
    removed: { id: target.id, title: target.title, template: target.template, entries: doomed.length },
  };
}

function maskAll(template: StoreTemplate, entry: StoreEntry, decrypt?: ((blob: unknown) => string) | undefined, mask = false) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry.values)) {
    out[k] = isSensitiveField(template, k) ? displaySensitive(v, { mask, decrypt }) : v;
  }
  return out;
}

// —— CLI 人读渲染 ——
export function renderEntryList(d: Awaited<ReturnType<typeof listEntries>>) {
  const lines = [`${d.count} 条 / 共 ${d.total} 条`];
  for (const e of d.entries) {
    lines.push(`  ${e.id}  ${(e.title || '（无名）').padEnd(16)} ${String(e.completeness.ratio).padStart(3)}% 完整度　[${e.template}]`);
    // v10：desc 是「这条是什么」的一句话，列表里就带出来——agent 不用逐条 entry get 才知道。
    if (e.desc) lines.push(`      ${e.desc}`);
    const missing = e.missing.slice(0, 6).map((m) => m.label).join('、');
    if (missing) lines.push(`      未填: ${missing}${e.missing.length > 6 ? ` 等 ${e.missing.length} 项` : ''}`);
    // 「不填」只报**真的空着**的可选字段。可选字段填了值还列出来，会让人以为
    // 这份数据缺东西（`excluded` 是策略标记，不是空值清单）。
    const skipped = (e.excluded || []).filter((m) => isBlank(e.values?.[m.key]));
    if (skipped.length) {
      lines.push(`      不填: ${skipped.map((m) => m.label).join('、')}（主动跳过，不计入完整度）`);
    }
  }
  lines.push('', '看全部字段: nx-sk entry get <id> --json　或　nx-sk entry fields --template <id>');
  return lines.join('\n');
}

/**
 * 一个字段值渲染成几行文本。
 * - 附件（`file` 字段，值可能是 id 列表）：解析成「附件名　物理路径」，**几个占几行**
 * - 结构清单（entrylist）：**一行一条**，`列名=值 · 列名=值`——清单本来就是拿来看的
 * - 原始资料（source）：**一行一条**，带类型与摘要——袋里的东西要能一眼分清是字还是文件
 * - 其它数组（tags 之类）：仍旧一行、顿号连接——不要顺手把它们也拆成多行
 */
function valueLines(d: Awaited<ReturnType<typeof getEntry>>, v: unknown, key: string): string[] {
  const type = d.fieldTypes?.[key];
  const files = (d.files || {}) as Record<string, { name: string; path: string }>;
  const asFile = (x: unknown) => (files[String(x)] ? `${files[String(x)].name}　${files[String(x)].path}` : null);
  // 「值本身就是一个/一组已解析的附件」是**类型无关**的通用分支，必须排在类型格式之前
  //（与重构前的顺序一致：md 的值若恰好是一个附件 id，也按附件路径显示）。
  if (Array.isArray(v) && v.length && v.every((x) => asFile(x))) return v.map(asFile) as string[];
  const one = asFile(v);
  if (one) return [one];
  // 类型专属的多行格式查行为体的 `format`：表格整张印出来（表头 + 数据 + 统计行 + 公式报错）、
  // 资料袋逐条、清单逐行、图文把 `![说明](f_x)` 换成文件名/路径；返回 null 的走通用分支。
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
  // 多行正文（YAML / Dockerfile / 一段说明）按行拆开再回填缩进。
  // 不拆的话只有第一行带着键名列宽，后面每一行都从第 0 列开始 ——
  // 一段 40 行的清单打印出来像"掉出了表格"，人眼完全没法对。
  return s.includes('\n') ? s.split('\n') : [s];
}

export function renderEntryGet(d: Awaited<ReturnType<typeof getEntry>>) {
  const c = d.completeness || ({} as { filled: number; total: number; ratio: number });
  // 只算**真的空着**的可选字段：填了值的可选字段不属于「跳过」，
  // 否则一份填满的资料会被报成「另有 7 项已标不填」，自相矛盾。
  const skipped = (d.excluded || []).filter((m) => isBlank(d.values?.[m.key]));
  const lines = [
    `${d.title || d.id}（${d.id}）· 条目模板 ${d.template} · 完整度 ${c.filled}/${c.total} = ${c.ratio}%`
    + (d.parent ? ` · 父级 ${d.parent}` : ' · 根')
    + (skipped.length ? ` · 另有 ${skipped.length} 项已标不填` : '')
    + `${d.mask ? ' · 已打码' : ''}`,
  ];
  if (d.desc) lines.push(`  ${d.desc}`);
  for (const [k, v] of Object.entries(d.values)) {
    if (v === null) continue;
    const rendered = valueLines(d, v, k);
    lines.push(`  ${k.padEnd(24)} ${rendered[0]}`);
    for (const extra of rendered.slice(1)) lines.push(`  ${' '.repeat(24)} ${extra}`);
  }
  if (d.missing.length) {
    lines.push('', `未填（${d.missing.length}）: ${d.missing.map((m) => `${m.label}(${m.key})`).join('、')}`);
  }
  // 「不填」和「未填」必须分开说：混在一起会让人以为这些字段还欠着，
  // 而它们恰恰是用户主动决定跳过的。
  if (skipped.length) {
    lines.push('', `不填（${skipped.length}）· 主动跳过、不计入完整度: `
      + skipped.map((m) => `${m.label}(${m.key}｜${m.fillLabel || m.fill})`).join('、'));
  }
  return lines.join('\n');
}

/**
 * 批量删条目 —— 面板上「勾一堆条目按删除」的后端。
 *
 * 与单个删除的差别：
 *   - 找不到的**跳过并记在 missing 里**（status: 'partial'），不让整批失败；
 *     批量操作里「另一个标签页刚删掉一条」比「全都没删」常见得多，整批回滚只会让人重来。
 *   - 一个都找不到才算错（NOT_FOUND）——那时确实是 id 给错了。
 *   - 只认 NOT_FOUND / CONFLICT 两种业务错，别的（比如解密失败）照常抛，不吞。
 */
export async function removeMany(refs: unknown, { template, 'dry-run': dryRun }: { template?: string; 'dry-run'?: boolean } = {}) {
  const list = (Array.isArray(refs) ? refs : String(refs ?? '').split(','))
    .map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!list.length) throw badInput('没有要删的条目（把 id 用逗号分隔，或重复传参）');

  const store = await loadStore();
  const ids = new Set<string>();
  const removed: Array<{ id: string; title: string; template: string }> = [];
  const missing: string[] = [];
  for (const ref of list) {
    let e: StoreEntry | null = null;
    try {
      e = resolveEntry(store, ref, template);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'NOT_FOUND' && code !== 'CONFLICT') throw err;
      e = null;
    }
    if (!e) { missing.push(ref); continue; }
    if (ids.has(e.id)) continue;
    ids.add(e.id);
    removed.push({ id: e.id, title: e.title, template: e.template });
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
  removed?: Array<{ id: string; title: string; template: string }>;
  wouldRemove?: Array<{ id: string; title: string; template: string }>;
  missing?: string[];
}

export function renderEntryRemoveMany(d: EntryRemoveManyView) {
  const list = d.removed || d.wouldRemove || [];
  const lines = [d.status === 'skipped'
    ? `试运行（未落盘）：将删除 ${d.count} 条条目`
    : `已删除 ${d.count} 条条目`];
  for (const e of list.slice(0, 20)) lines.push(`  ${e.title || '（无名）'}（${e.id}）· ${e.template}`);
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
  template?: string;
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
    return `已创建条目 ${d.title}（${d.id}）· 条目模板 ${d.template} · 完整度 ${c.filled}/${c.total} = ${c.ratio}%`
      + (d.createdFields?.length ? `\n新增字段: ${d.createdFields.join(', ')}` : '');
  }
  const extra = d.newFields?.length ? `\n新增字段: ${d.newFields.join(', ')}` : '';
  return `已更新条目 ${d.title}（${d.id}）· 改动 ${(d.changed || []).join(', ')} · 完整度 ${c.filled}/${c.total} = ${c.ratio}%${extra}`;
}

