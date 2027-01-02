// 结构树的**服务端操作**（任务 #76）：move / block-add / block-set / block-remove / block-restore。
//
// 所有拖拽都归一成 `move`（换序 / 移入容器 / 回到根 / side 并排），块操作只改结构、不碰值：
// 值仍然住在 field_data，按 key 取；容器根本没有值。写回走 store.writeEntryStructure
// （一次全量写行集），所以每个动作只有「算出期望的树」与「落盘」两步。
import { entryStructures, isDetachedField, loadStore, writeEntryStructure } from '../../core/store.ts';
import { isFieldHashKey, newFieldKey } from '../../core/db/identity.ts';
import { badInput, notFound } from '../../core/errors.ts';
import { SOURCE_FIELD, FIELD_TYPES } from '../../core/fields.ts';
import { canonicalFieldType, type FieldDef } from '../../shared/fields/types.ts';
import {
  DOC_INDENT_STYLES, DOC_MAX_INDENT, DOC_MEDIA_STYLES, DOC_REF_STYLES, DOC_STYLES, isDocStyle, type DocStyle,
} from '../../shared/docBlocks.ts';
import {
  addBlock, buildTreeFromDefs, dissolveContainers, moveBlock, newContainerKey, removeBlock,
  restoreBlock, rowsToTree, setBlock, type ContainerLayout, type TreeRow,
} from '../../shared/structureTree.ts';
import { getEntry, updateEntry } from './crud.ts';
import { resolveEntry } from './shared.ts';

interface EntryTreeCtx {
  entryId: string;
  entryTitle: string;
  tree: TreeRow[];
  values: Record<string, unknown>;
}

/** 读一条条目的结构树；没有自己的行（旧数据）就按内置 source 现推一份。 */
async function loadEntryTree(ref: unknown): Promise<EntryTreeCtx> {
  const store = await loadStore();
  const entry = resolveEntry(store, ref);
  const rows = entryStructures(store).get(entry.id) || [];
  const tree = rows.length ? rowsToTree(rows) : buildTreeFromDefs([SOURCE_FIELD] as unknown as FieldDef[]);
  return { entryId: entry.id, entryTitle: entry.title, tree, values: entry.values || {} };
}

/** `--to` 的三种写法：容器 key / root / 空串（都是根）。 */
function parentOfArg(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s || s === 'root' || s === '__root__') return null;
  return s;
}

/**
 * 把一个用户敲的块引用解析成树里的行 key：key 精确优先，其次**名称**（label / 容器标题）。
 * v16：字段 key 是哈希，人不该背它——CLI 里写名称、`entry get` 里看到的也是名称。
 * 同名多命中 = 二义，报错并列出行 key。
 */
function resolveBlockKey(tree: TreeRow[], raw: unknown): string {
  const key = String(raw ?? '').trim();
  if (!key) return '';
  if (tree.some((r) => r.key === key)) return key;
  const byName = tree.filter((r) => {
    const label = String(r.label ?? '').trim();
    const title = String(r.props?.title ?? '').trim();
    return label === key || title === key;
  });
  if (!byName.length) return key;
  if (byName.length > 1) {
    throw badInput(`块「${key}」在结构树里有 ${byName.length} 个同名命中（${byName.map((r) => r.key).join(', ')}），请用块 id 精确指定`);
  }
  return byName[0].key;
}

function parseLayout(raw: unknown): ContainerLayout | undefined {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).trim();
  if (s !== 'stack' && s !== 'row') throw badInput(`--layout 只能是 stack 或 row，收到 "${s}"`);
  return s;
}

function parseRatios(raw: unknown): number[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  const nums = list.map((x) => Number(String(x).trim())).filter((x) => Number.isFinite(x) && x > 0);
  if (!nums.length) throw badInput('--ratios 需要正数列表，例如 --ratios 0.3,0.7');
  return nums;
}

/** 「没改」也要把 from 说清楚：调用方据此判断是幂等还是真失败。 */
function movedFrom(tree: TreeRow[], key: string): string {
  return tree.find((r) => r.key === key)?.parent ?? '';
}

/** 行集落盘后，把自动拆掉的外壳也算进返回（诊断面板/CLI 都能看到树自己收敛了）。 */
async function persist(ctx: EntryTreeCtx, rows: TreeRow[], extra: Record<string, unknown>, dissolveKeys?: string[]) {
  const dissolved = dissolveContainers(rows, dissolveKeys);
  const ok = await writeEntryStructure(ctx.entryId, dissolved.rows);
  if (!ok) throw notFound(`条目结构已不存在: ${ctx.entryId}`);
  const got = await getEntry(ctx.entryId);
  return { ...got, ...extra, ...(dissolved.dissolved.length ? { dissolved: dissolved.dissolved } : {}) };
}

/**
 * `entry block-move`：把一个块移到别处（换序 / 移入容器 / 回到根 / 并排）。
 * （`entry move` 已被「移动条目」占用，块移动只能另起一个动词。）
 * 同父 + 没给 --before = 接尾；`--side left|right` 时 `--before` 是**锚点块**。
 */
export async function moveEntryBlock(ref: unknown, ctx: {
  key?: unknown; to?: unknown; before?: unknown; side?: unknown; 'dry-run'?: boolean;
} = {}) {
  const rawKey = String(ctx.key ?? '').trim();
  if (!rawKey) throw badInput('缺少 --key <块 key>（要移动哪个块）');
  const { tree, ...rest } = await loadEntryTree(ref);
  const key = resolveBlockKey(tree, rawKey);
  const from = movedFrom(tree, key);
  const rawTo = parentOfArg(ctx.to);
  const target = rawTo === null ? null : resolveBlockKey(tree, rawTo);
  const side = ctx.side === 'left' || ctx.side === 'right' ? ctx.side : null;
  if (ctx.side !== undefined && !side) throw badInput('--side 只能是 left 或 right');
  const before = ctx.before === undefined || ctx.before === null ? null : resolveBlockKey(tree, String(ctx.before));
  const res = moveBlock(tree, { key, parent: target, before, side });
  if (res.error) throw badInput(res.error);
  if (!res.changed) {
    return { status: 'skipped', reason: 'unchanged', entry: rest.entryId, field: key, from, to: target ?? 'root' };
  }
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: rest.entryId, field: key, from, to: target ?? 'root', side };
  }
  // 自动解散只看**这次被搬空/包出来**的容器：旧父可能只剩一列，并排时可能包出一条空壳。
  // 搬进去的那一边不解散——用户显式建的容器不该因为「刚装了一块」就被拆掉。
  const affected = [...new Set([from, res.created ?? ''].filter(Boolean))];
  return persist({ ...rest, tree }, res.rows, {
    moved: true, field: key, from, to: target ?? 'root', before: ctx.before || undefined, side: side || undefined,
  }, affected);
}

/** `entry block-add`：加一个字段块或容器块。 */
export async function addEntryBlock(ref: unknown, ctx: {
  key?: unknown; name?: unknown; kind?: unknown; type?: unknown; label?: unknown;
  parent?: unknown; before?: unknown; layout?: unknown; title?: unknown; value?: unknown;
  options?: unknown; columns?: unknown; fields?: unknown; maxRows?: unknown;
  'doc-style'?: unknown; 'doc-checked'?: unknown; 'doc-indent'?: unknown; set?: unknown;
  'field-key'?: unknown;
  template?: string; 'dry-run'?: boolean;
} = {}) {
  const { tree, ...rest } = await loadEntryTree(ref);
  const kind = ctx.kind === 'container' ? 'container' : 'field';
  // v16：名称 = 用户输入（--name / --label / --title / 旧写法 --key 三选一，后者当名称兜底）；
  // **字段 key 恒由系统生成**（哈希），调用方给什么都不采纳——key 不是用户定义的东西。
  // 容器 key 只是结构标识，可沿用调用方给的。
  const name = String(ctx.name ?? ctx.label ?? ctx.title ?? (kind === 'field' ? ctx.key : '') ?? '').trim();
  // 任务 #217：面板「乐观加块」会先按 f_<16 位十六进制> 预分配 key（先在界面画出新块并立刻聚焦，
  // 不等服务端往返），这里只认这种系统哈希形态且不撞车的预分配；其它任何写法仍旧由系统生成。
  const proposedKey = String(ctx['field-key'] ?? '').trim();
  const key = kind === 'container'
    ? (String(ctx.key ?? '').trim() || newContainerKey(tree))
    : (isFieldHashKey(proposedKey) && !tree.some((r) => r.key === proposedKey)
      ? proposedKey
      : newFieldKey(rest.entryId));
  // 旧名 debug 归一为 reference（#124）：老脚本 --type debug 照常建出引用字段。
  const type = canonicalFieldType(ctx.type || 'text');
  if (kind === 'field' && !name) throw badInput('缺少 --name（字段需要一个名称）');
  if (kind === 'field') {
    if (!(FIELD_TYPES as readonly string[]).includes(type)) {
      throw badInput(`未知字段类型 "${type}"（可用: ${FIELD_TYPES.join(', ')}）`);
    }
    if (key === SOURCE_FIELD.key) throw badInput(`「${SOURCE_FIELD.label}」是每个条目自带的内置字段，不给重复添加。`);
  }
  const label = name || key;
  // 任务 #216：文档块样式（文档视图里的 Notion 式块）。媒体类样式（图片/附件）必须挂在 file 字段上。
  const rawDocStyle = ctx['doc-style'];
  let docStyle: DocStyle | undefined;
  if (rawDocStyle !== undefined && rawDocStyle !== null && rawDocStyle !== '') {
    if (!isDocStyle(rawDocStyle)) throw badInput(`未知文档块样式 "${String(rawDocStyle)}"（可用: ${DOC_STYLES.join(', ')}）`);
    docStyle = rawDocStyle;
    if (kind !== 'field') throw badInput('容器不能设置文档块样式');
    if (DOC_MEDIA_STYLES.has(docStyle) && type !== 'file') throw badInput(`「${docStyle}」块要用 file 字段（--type file）`);
    if (DOC_REF_STYLES.has(docStyle) && type !== 'reference') throw badInput(`「${docStyle}」块要用 reference 字段（--type reference）`);
    if (!DOC_MEDIA_STYLES.has(docStyle) && !DOC_REF_STYLES.has(docStyle) && type === 'file') throw badInput(`file 字段只承载 image / attachment 块，收到样式 "${docStyle}"`);
    // 与 block-set 同一道硬约束：非媒体 / 非页面链接样式只能挂在 text 上（table/number 挂 p 会在文档视图里
    // 被当成文字块渲染成 [object Object]，一打字就把多维表格的值写成字符串）。
    if (!DOC_MEDIA_STYLES.has(docStyle) && !DOC_REF_STYLES.has(docStyle) && type !== 'text') throw badInput(`样式「${docStyle}」只适用于 text 字段（当前 ${type}）`);
  }
  const parentRaw = parentOfArg(ctx.parent);
  const beforeKey = ctx.before === undefined || ctx.before === null ? null : resolveBlockKey(tree, String(ctx.before));
  let parentKey = parentRaw === null ? null : resolveBlockKey(tree, parentRaw);
  // 面板的多行粘贴是「循环里连发 block-add」：循环持有的结构快照是旧的，上一轮刚建的锚点
  // 它还不知道，于是没给 parent，块就掉到根上（评审实测：容器里粘 3 行，第 3 行 parent=root）。
  // 锚点在库里存在且没归档时按它继承父级——一处收口，CLI 的 `--before` 也顺带受益。
  if (parentKey === null && beforeKey) {
    const anchor = tree.find((r) => r.key === beforeKey && !r.archived);
    if (anchor) parentKey = anchor.parent ?? null;
  }
  // 容器的 type 恒为 group（--type 只对字段有意义，容器给了也忽略）。
  const res = addBlock(tree, {
    key,
    kind,
    type,
    label,
    parent: parentKey,
    before: beforeKey,
    layout: parseLayout(ctx.layout),
    title: ctx.title === undefined ? undefined : String(ctx.title),
  });
  if (res.error) throw badInput(res.error);
  // 复杂字段的初始配置（select options / table columns / entrylist fields / maxRows）
  // 由 block-add 一并写进 spec；否则新加出来的是缺配置的空壳。
  const row = res.rows.find((r) => r.key === key)!;
  const extra: Record<string, unknown> = {};
  for (const k of ['options', 'columns', 'fields', 'maxRows'] as const) {
    if (ctx[k] !== undefined && ctx[k] !== null && ctx[k] !== '') extra[k] = ctx[k];
  }
  if (docStyle) extra.docStyle = docStyle;
  if (ctx['doc-checked'] === true) extra.docChecked = true;
  if (ctx['doc-indent'] !== undefined && ctx['doc-indent'] !== null && ctx['doc-indent'] !== '') {
    const level = Math.trunc(Number(ctx['doc-indent']));
    if (!Number.isFinite(level) || level < 0 || level > DOC_MAX_INDENT) {
      throw badInput(`--doc-indent 只能是 0~${DOC_MAX_INDENT} 的整数，收到 ${String(ctx['doc-indent'])}`);
    }
    if (!docStyle || !DOC_INDENT_STYLES.has(docStyle)) throw badInput('只有列表 / 待办块能设置缩进层级（--doc-style ul / ol / todo）');
    if (level > 0) extra.docIndent = level;
  }
  if (Object.keys(extra).length) row.spec = { ...(row.spec || {}), key, label, type, ...extra };
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: rest.entryId, wouldAdd: { key, kind, label } };
  }
  const got = await persist({ ...rest, tree }, res.rows, { added: { key, kind, label } }, []);
  // 顺带给初值：走 entry update 的同一条封装链（凭据样 key 落盘即密文）。
  // 「随结构操作一起落盘的值」（ctx.set：拆块时把当前块的左半句带过来）走同一次请求，
  // 面板不必再发第二个 PATCH——否则两次 HTTP 之间刷新会把半句重复成两句。
  const hasValue = kind === 'field' && ctx.value !== undefined && ctx.value !== '';
  const extraSet = ctx.set && typeof ctx.set === 'object' && !Array.isArray(ctx.set)
    ? { ...(ctx.set as Record<string, unknown>) } : {};
  const setPatch = { ...extraSet, ...(hasValue ? { [key]: ctx.value } : {}) };
  if (Object.keys(setPatch).length) {
    await updateEntry(rest.entryId, { set: setPatch });
    return {
      ...(await getEntry(rest.entryId)), added: { key, kind, label },
      ...(hasValue ? { valueSet: true } : {}),
      ...(Object.keys(extraSet).length ? { setKeys: Object.keys(extraSet) } : {}),
    };
  }
  return got;
}

/** `entry block-set`：改容器属性（title / collapsed / layout / ratios）或字段的名称。 */
export async function setEntryBlock(ref: unknown, ctx: {
  key?: unknown; title?: unknown; collapsed?: unknown; layout?: unknown; ratios?: unknown;
  name?: unknown; label?: unknown; type?: unknown;
  'doc-style'?: unknown; 'doc-checked'?: unknown; 'doc-indent'?: unknown;
  'dry-run'?: boolean;
} = {}) {
  const rawKey = String(ctx.key ?? '').trim();
  if (!rawKey) throw badInput('缺少 --key <块 key>');
  const { tree, values, ...rest } = await loadEntryTree(ref);
  const key = resolveBlockKey(tree, rawKey);
  const nextType = ctx.type === undefined || ctx.type === '' ? undefined : canonicalFieldType(ctx.type);
  if (nextType !== undefined) {
    if (!(FIELD_TYPES as readonly string[]).includes(nextType)) {
      throw badInput(`未知字段类型 "${nextType}"（可用: ${FIELD_TYPES.join(', ')}）`);
    }
    // 只允许「不需要额外列/子字段配置」的纯标量转换：table/entrylist/file/shortcut
    // 直接转会得到缺 columns/fields 的空壳。UI 过滤是第一道，服务端这道是硬约束。
    const convertible = new Set(['text', 'textarea', 'md', 'number', 'date', 'month', 'bool', 'select', 'tags', 'file']);
    if (!convertible.has(nextType)) {
      throw badInput(`暂不支持把空块转成 ${nextType}（缺少列/子字段配置；请用 block-add 新加）`);
    }
    if (key === SOURCE_FIELD.key) throw badInput(`「${SOURCE_FIELD.label}」是内置字段，不能转换类型。`);
    const v = values[key];
    const empty = v === undefined || v === null || v === ''
      || (Array.isArray(v) && v.length === 0);
    if (!empty) throw badInput('只能把空字段转成别的类型：先清空这个字段的值（避免明文/密文与值形状错配）。');
    const row = tree.find((r) => r.key === key);
    if (!row) throw notFound(`条目「${rest.entryTitle || rest.entryId}」没有块: ${key}`);
    if (row.kind === 'container') throw badInput('容器不能转换成字段。');
  }
  const res = setBlock(tree, {
    key,
    title: ctx.title === undefined ? undefined : String(ctx.title),
    collapsed: ctx.collapsed === undefined ? undefined : ctx.collapsed === true,
    layout: parseLayout(ctx.layout),
    ratios: parseRatios(ctx.ratios),
    label: (ctx.name ?? ctx.label) === undefined ? undefined : String(ctx.name ?? ctx.label),
  });
  if (res.error) throw badInput(res.error);
  // 空块「转成别的类型」：只换 type/spec，不动 key、不动值、不动结构位置。
  const row = res.rows.find((r) => r.key === key)!;
  if (nextType !== undefined) {
    if (row.kind === 'container') throw badInput('容器不能转换成字段。');
    row.type = nextType;
    // 换类型后旧的文档块样式不再成立（text ↔ file 的值形状不同），由本次 doc-style 重新给。
    const { docStyle: _dropStyle, docChecked: _dropChecked, ...kept } = (row.spec || {}) as Record<string, unknown>;
    row.spec = { ...kept, key, label: row.label, type: nextType };
  }
  // 任务 #216：文档块样式 / 待办勾选态。样式只能在同值形状的字段类型之间切：
  // 媒体类（image / attachment）挂 file，其余挂 text。
  const rawDocStyle = ctx['doc-style'];
  let styleChanged = false;
  if (rawDocStyle !== undefined && rawDocStyle !== null && rawDocStyle !== '') {
    if (!isDocStyle(rawDocStyle)) throw badInput(`未知文档块样式 "${String(rawDocStyle)}"（可用: ${DOC_STYLES.join(', ')}）`);
    if (row.kind === 'container') throw badInput('容器不能设置文档块样式');
    const wantMedia = DOC_MEDIA_STYLES.has(rawDocStyle);
    const wantRef = DOC_REF_STYLES.has(rawDocStyle);
    if (wantMedia && row.type !== 'file') throw badInput(`「${rawDocStyle}」块要用 file 字段`);
    if (wantRef && row.type !== 'reference') throw badInput(`「${rawDocStyle}」块要用 reference 字段`);
    if (!wantMedia && !wantRef && row.type !== 'text') throw badInput(`样式「${rawDocStyle}」只适用于 text 字段（当前 ${row.type}）`);
    if ((row.spec || {}).docStyle !== rawDocStyle) styleChanged = true;
    row.spec = { ...(row.spec || {}), docStyle: rawDocStyle };
  }
  // 任务 #216：列表缩进层级（Tab / Shift+Tab）。只有列表 / 待办能缩进；0 = 顶格（不落 spec）。
  let indentChanged = false;
  if (ctx['doc-indent'] !== undefined && ctx['doc-indent'] !== null && ctx['doc-indent'] !== '') {
    const level = Math.trunc(Number(ctx['doc-indent']));
    if (!Number.isFinite(level) || level < 0 || level > DOC_MAX_INDENT) {
      throw badInput(`--doc-indent 只能是 0~${DOC_MAX_INDENT} 的整数，收到 ${String(ctx['doc-indent'])}`);
    }
    const styleNow = (row.spec || {}).docStyle;
    if (!styleNow || !DOC_INDENT_STYLES.has(String(styleNow))) {
      throw badInput('只有列表 / 待办块能设置缩进层级');
    }
    if ((Number((row.spec || {}).docIndent) || 0) !== level) indentChanged = true;
    const spec = { ...(row.spec || {}) };
    if (level > 0) spec.docIndent = level; else delete spec.docIndent;
    row.spec = spec;
  }
  let checkedChanged = false;
  if (ctx['doc-checked'] !== undefined) {
    const nextChecked = ctx['doc-checked'] === true;
    if (((row.spec || {}).docChecked === true) !== nextChecked) checkedChanged = true;
    const spec = { ...(row.spec || {}) };
    if (nextChecked) spec.docChecked = true; else delete spec.docChecked;
    row.spec = spec;
  }
  const changed = res.changed || nextType !== undefined || styleChanged || checkedChanged || indentChanged;
  if (!changed) return { status: 'skipped', reason: 'unchanged', entry: rest.entryId, block: key };
  if (ctx['dry-run']) return { status: 'skipped', dryRun: true, entry: rest.entryId, wouldSet: { key, ...ctx } };
  return persist({ ...rest, tree: res.rows, values }, res.rows, {
    updated: true, block: key,
    ...(nextType ? { type: nextType } : {}),
    ...(rawDocStyle ? { docStyle: rawDocStyle } : {}),
  }, []);
}

/** `entry block-remove`：容器 → 子块提升一层；字段 → 归档（值保留）。 */
export async function removeEntryBlock(ref: unknown, ctx: { key?: unknown; set?: unknown; 'dry-run'?: boolean } = {}) {
  const rawKey = String(ctx.key ?? '').trim();
  if (!rawKey) throw badInput('缺少 --key <块 key>');
  const { tree, ...rest } = await loadEntryTree(ref);
  const key = resolveBlockKey(tree, rawKey);
  const row = tree.find((r) => r.key === key);
  if (!row) throw notFound(`条目「${rest.entryTitle || rest.entryId}」没有块: ${key}（看结构: nx-sk entry get ${rest.entryId}）`);
  if (row.key === SOURCE_FIELD.key) {
    throw badInput(`「${SOURCE_FIELD.label}」是每个条目自带的内置字段，不给移除。`);
  }
  if (row.archived) throw badInput(`块「${key}」已经归档过了；要找回用 entry block-restore --key ${key}`);
  const res = removeBlock(tree, key);
  if (res.error) throw badInput(res.error);
  const kind = row.kind;
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: rest.entryId, wouldRemove: { key, kind } };
  }
  // 并块：先写「合并后的值」再归档被并掉的行——同一次请求内完成。
  // 顺序刻意是「先写值、后改结构」：万一第二步失败，最坏是文字重复（可读），而不是丢字。
  const extraSet = ctx.set && typeof ctx.set === 'object' && !Array.isArray(ctx.set)
    ? { ...(ctx.set as Record<string, unknown>) } : {};
  if (Object.keys(extraSet).length) await updateEntry(rest.entryId, { set: extraSet });
  return persist({ ...rest, tree }, res.rows, {
    removed: true,
    block: { key, kind },
    // 容器的子块提升一层：把这些 key 报回去，调用方知道树被摊平了哪里。
    promoted: kind === 'container' ? res.touched : undefined,
  }, row.parent ? [row.parent] : []);
}

/** `entry block-restore`：把一个归档的字段块放回原处（值原样回来）。 */
export async function restoreEntryBlock(ref: unknown, ctx: { key?: unknown; 'dry-run'?: boolean } = {}) {
  const rawKey = String(ctx.key ?? '').trim();
  if (!rawKey) throw badInput('缺少 --key <块 key>');
  const { tree, ...rest } = await loadEntryTree(ref);
  const key = resolveBlockKey(tree, rawKey);
  const row = tree.find((r) => r.key === key);
  if (!row) throw notFound(`条目「${rest.entryTitle || rest.entryId}」没有块: ${key}`);
  if (!row.archived && !isDetachedField({ meta: row.meta })) {
    throw badInput(`块「${key}」没有被归档过，无需恢复`);
  }
  const res = restoreBlock(tree, key);
  if (res.error) throw badInput(res.error);
  if (ctx['dry-run']) return { status: 'skipped', dryRun: true, entry: rest.entryId, wouldRestore: key };
  return persist({ ...rest, tree }, res.rows, { restored: true, block: key }, []);
}

// —— CLI 人读渲染 ——
// v16：人读输出一律显示**名称**；块 id（哈希）只在 JSON 里出现，不往屏幕上摆。

interface StructureNode {
  key: string; kind: string; depth: number; label?: string;
  props?: { title?: string; layout?: string };
}

/** 结果里带的结构树 → 缩进文本（`depth` 就是层级）。 */
function renderBlocks(d: unknown): string {
  const structure = (d as { structure?: StructureNode[] }).structure || [];
  const lines = ['结构树（缩进 = 层级）：'];
  for (const x of structure) {
    const pad = '  '.repeat(x.depth + 1);
    const name = String(x.props?.title || x.label || x.key);
    lines.push(x.kind === 'container'
      ? `${pad}▸ ${name}　容器 · ${x.props?.layout === 'row' ? '并列' : '纵向'}`
      : `${pad}· ${name}`);
  }
  return lines.join('\n');
}

/** 把块 key 翻成名称（结构里找不到就原样返回）。 */
function nameIn(d: unknown, key: string | null | undefined): string {
  if (!key) return '';
  const structure = (d as { structure?: StructureNode[] }).structure || [];
  const node = structure.find((x) => x.key === key);
  return node ? String(node.props?.title || node.label || node.key) : key;
}

/** 落点的人读说法：容器显示名称，根 = 正文。 */
const where = (parent: string | null | undefined): string => (parent ? `${parent} 里` : '正文（根）');

export function renderBlockMove(d: Awaited<ReturnType<typeof moveEntryBlock>>) {
  const x = d as unknown as {
    status?: string; reason?: string; dryRun?: boolean; entry?: string; field?: string;
    from?: string; to?: string; side?: string; dissolved?: string[];
  };
  const field = nameIn(d, x.field);
  const toName = x.to === 'root' ? '' : nameIn(d, x.to);
  if (x.status === 'skipped' && x.reason === 'unchanged') return `没有改动：块「${field}」已经在${where(toName)}了`;
  if (x.status === 'skipped') return `试运行（未落盘）：将把块「${field}」移到${where(toName)}${x.side ? `（并排 ${x.side}）` : ''}`;
  const note = x.dissolved?.length ? `　自动解散空壳: ${x.dissolved.map((k) => nameIn(d, k)).join(', ')}` : '';
  return `已把块「${field}」从${where(nameIn(d, x.from))}移到${where(toName)}${x.side ? `（并排 ${x.side}）` : ''}${note}\n${renderBlocks(d)}`;
}

export function renderBlockAdd(d: Awaited<ReturnType<typeof addEntryBlock>>) {
  const x = d as unknown as { status?: string; dryRun?: boolean; added?: { key: string; kind: string; label?: string }; wouldAdd?: { key: string; kind: string; label?: string } };
  const a = x.added || x.wouldAdd;
  const name = a?.label || nameIn(d, a?.key);
  if (x.status === 'skipped') return `试运行（未落盘）：将添加${a?.kind === 'container' ? '容器' : '字段'}块「${name}」`;
  return `已添加${a?.kind === 'container' ? '容器' : '字段'}块「${name}」\n${renderBlocks(d)}`;
}

export function renderBlockSet(d: Awaited<ReturnType<typeof setEntryBlock>>) {
  const x = d as unknown as { status?: string; reason?: string; block?: string; dryRun?: boolean };
  const name = nameIn(d, x.block);
  if (x.status === 'skipped' && x.reason === 'unchanged') return `没有改动：块「${name}」的属性已经是这样`;
  if (x.status === 'skipped') return `试运行（未落盘）：将更新块「${name}」的属性`;
  return `已更新块「${name}」的属性\n${renderBlocks(d)}`;
}

export function renderBlockRemove(d: Awaited<ReturnType<typeof removeEntryBlock>>) {
  const x = d as unknown as {
    status?: string; dryRun?: boolean; block?: { key: string; kind: string };
    wouldRemove?: { key: string; kind: string }; promoted?: string[];
  };
  const b = x.block || x.wouldRemove;
  const name = nameIn(d, b?.key);
  if (x.status === 'skipped') return `试运行（未落盘）：将移除块「${name}」（${b?.kind === 'container' ? '容器，子块提升一层' : '字段，归档且值保留'}）`;
  const tail = b?.kind === 'container'
    ? `（容器已拆，子块提升一层${x.promoted?.length ? `: ${x.promoted.map((k) => nameIn(d, k)).join(', ')}` : ''}）`
    : '（字段已归档，值仍保留：entry block-restore --key ' + name + ' 找回）';
  return `已移除块「${name}」${tail}\n${renderBlocks(d)}`;
}

export function renderBlockRestore(d: Awaited<ReturnType<typeof restoreEntryBlock>>) {
  const x = d as unknown as { status?: string; dryRun?: boolean; block?: string; wouldRestore?: string };
  const name = nameIn(d, x.wouldRestore ?? x.block);
  if (x.status === 'skipped') return `试运行（未落盘）：将恢复块「${name}」`;
  return `已恢复块「${name}」，值原样回来\n${renderBlocks(d)}`;
}
