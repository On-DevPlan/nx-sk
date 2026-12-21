// dbdesign 模块：把「可视化数据库设计」做成**两端同源**的能力。
//
// 四个 action 分工（都只动值，不动结构；字段本身用 entry add-field / block-add 建）：
//   · dbdesign.get     —— 读一份设计 + 问题清单 + 用户评论（notes）+ AI 评论（aiNotes）（AI 的主入口）；
//   · dbdesign.set     —— 整份替换（AI 一次改完写回同一份值）；
//   · dbdesign.note    —— 往表/列上追加一条评论（默认用户评论 notes；--ai 写 AI 评论 aiNotes）；
//   · dbdesign.export  —— 导出 PostgreSQL / MySQL 建表语句（CLI 直接打印或落盘）。
//
// 为什么放在独立模块而不是 entries：设计图有自己的一套语义（表 / 列 / 外键 / 评论 / DDL），
// 塞进 entries 会让那个已经很大的模块继续长；值仍然住在条目字段里，模块只做「这个字段怎么读怎么写」。
// 模块之间不许互相 import，所以这里只用 core 的通用能力（loadStore / mutateStore / 字段行为）。
import { badInput, notFound } from '../../core/errors.ts';
import { loadStore, entryStructures, mutateStore } from '../../core/store.ts';
import { resolveEntryOr } from '../../core/default-entry.ts';
import { isContainerDef } from '../../shared/defTree.ts';
import { behaviorOf } from '../../core/fields/registry.ts';
import {
  DBDESIGN_DIALECTS, DBDESIGN_SCHEMA, DIALECT_LABELS, dbDesignProblems, dbDesignSummary,
  exportDdl, formatDbDesign, noteScopeLabel, notesFor, parseDbDesign,
} from '../../shared/fields/dbdesign/index.ts';
import { layoutDesign } from '../../shared/fields/dbdesign/layout.ts';
import { parseSqlDesign } from '../../shared/fields/dbdesign/sql.ts';
import type {
  DbDesignDialect, DbDesignDoc, DbDesignNote, FieldDef,
} from '../../shared/fields/types.ts';

/** 一份设计 + 它住在哪（条目 + 字段）。 */
interface Located {
  entryId: string;
  entryTitle: string;
  fieldKey: string;
  fieldLabel: string;
  doc: DbDesignDoc;
}

/**
 * 在条目自身的结构行里找字段（key 精确优先，其次名称）。
 * 与 quick 模块同一口径：不 import entries，只读 core 的结构行。
 */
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

async function locate(entry: unknown, field: unknown): Promise<Located> {
  const fieldName = String(field ?? '').trim();
  if (!fieldName) throw badInput('要指定字段：--field <字段 id 或名称>（dbdesign 值住在某个条目字段里）');
  const store = await loadStore();
  const target = resolveEntryOr(store, entry);
  const rows = entryStructures(store).get(target.id) || [];
  const def = findFieldDef(rows, fieldName);
  if (!def) {
    const names = rows
      .filter((r) => r.kind !== 'container')
      .map((r) => String((r.spec as { label?: string } | null)?.label || r.key))
      .join('、') || '（没有字段）';
    throw notFound(`条目「${target.title || target.id}」没有字段「${fieldName}」——现有：${names}`);
  }
  if (def.type !== 'dbdesign') {
    throw badInput(`字段「${def.label}」是 ${def.type}，不是 dbdesign（数据库设计）——先用 entry block-add --type dbdesign 建一个`);
  }
  const raw = target.values[def.key];
  return {
    entryId: target.id,
    entryTitle: target.title,
    fieldKey: def.key,
    fieldLabel: String(def.label || def.key),
    doc: parseDbDesign(raw),
  };
}

/**
 * 读：设计 + 问题 + 评论（可按表/列/单条评论过滤）。
 *
 * `--note <id>`（任务 #136）是「面板上复制给 AI」那条链的落点：人读输出只列最近 10 条评论、
 * 且不带 id，评论一多 AI 就没法确定要改哪条。给了 note 时两边数组各自只留命中的那一条，
 * 并回填它挂的对象（表 / 列）与所属字段（noteKind），agent 不必再自己从 id 里猜。
 */
export async function getDesign(ctx: {
  entry?: string; field?: string; table?: string; column?: string; note?: string;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  const noteId = String(ctx.note ?? '').trim();
  const allNotes = [...loc.doc.notes, ...loc.doc.aiNotes];
  if (noteId && !allNotes.some((n) => n.id === noteId)) {
    throw notFound(`设计里没有评论 id「${noteId}」——现有：${allNotes.map((n) => n.id).join('、') || '（没有评论）'}`);
  }
  // 用户评论（notes）与 AI 评论（aiNotes）是两个独立 JSON 字段（任务 #143），
  // get 分别返回两个数组；--note 在两边都找，命中的那条落在对应数组里。
  const notes = noteId
    ? loc.doc.notes.filter((n) => n.id === noteId)
    : notesFor(loc.doc, ctx.table || null, ctx.column || null);
  const aiNotes = noteId
    ? loc.doc.aiNotes.filter((n) => n.id === noteId)
    : notesFor(loc.doc, ctx.table || null, ctx.column || null, 'ai');
  const matched = noteId ? (notes[0] || aiNotes[0]) : undefined;
  return {
    entry: loc.entryId,
    entryTitle: loc.entryTitle,
    field: loc.fieldKey,
    fieldLabel: loc.fieldLabel,
    summary: dbDesignSummary(loc.doc),
    dialect: loc.doc.dialect,
    title: loc.doc.title || '',
    tables: loc.doc.tables,
    notes,
    aiNotes,
    // 指定单条评论时，把「它挂在哪」和它属于哪个字段直接给出来（表名 / 列名，不是 id）。
    ...(noteId && matched ? {
      noteScope: noteScopeLabel(loc.doc, matched),
      noteKind: notes.length ? 'user' : 'ai',
    } : {}),
    problems: dbDesignProblems(loc.doc),
  };
}

export function renderGet(d: Awaited<ReturnType<typeof getDesign>>) {
  const lines = [`${d.entryTitle} · 字段「${d.fieldLabel}」`];
  lines.push(...formatDbDesign({
    v: 1, schema: DBDESIGN_SCHEMA, dialect: d.dialect, title: d.title,
    tables: d.tables, notes: d.notes, aiNotes: d.aiNotes,
  }));
  if (d.problems.length) {
    lines.push('', `问题（${d.problems.length}）:`);
    for (const p of d.problems) lines.push(`  - ${p.message}`);
  }
  return lines.join('\n');
}

/**
 * 写：整份替换。值先过字段行为（与 entry update 同一条 coerce），所以 CLI / 面板 / AI
 * 三条入口写出来的形状一致；评论合并规则由调用方决定（默认**覆盖**，`--keep-notes` 追加保留旧评论）。
 */
export async function setDesign(ctx: {
  entry?: string; field?: string; data?: unknown; dialect?: string; 'keep-notes'?: boolean; 'dry-run'?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  if (ctx.data === undefined || ctx.data === null || ctx.data === '') {
    throw badInput('缺少 --data（整份设计 JSON，或 @file.json）');
  }
  const incoming = parseDbDesign(ctx.data);
  if (ctx.dialect !== undefined && ctx.dialect !== '') {
    const dialect = String(ctx.dialect).trim() as DbDesignDialect;
    if (!(DBDESIGN_DIALECTS as readonly string[]).includes(dialect)) {
      throw badInput(`--dialect 只能是 ${DBDESIGN_DIALECTS.join(' / ')}，收到「${ctx.dialect}」`);
    }
    incoming.dialect = dialect;
  }
  // 评论：默认沿用新值里给的（AI 可以整份重写）；--keep-notes 时两份评论各自接在后面。
  // 用户评论（notes）与 AI 评论（aiNotes）分开合并，绝不跨字段搬（任务 #143）。
  if (ctx['keep-notes']) {
    incoming.notes = dedupeNotes([...loc.doc.notes, ...incoming.notes]);
    incoming.aiNotes = dedupeNotes([...loc.doc.aiNotes, ...incoming.aiNotes]);
  }
  const def = { key: loc.fieldKey, label: loc.fieldLabel, type: 'dbdesign' } as FieldDef;
  const value = behaviorOf('dbdesign').coerce(def, incoming);
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey,
      wouldSet: {
        tables: incoming.tables.length, notes: incoming.notes.length,
        aiNotes: incoming.aiNotes.length, dialect: incoming.dialect,
      },
    };
  }
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
  const after = await getDesign({ entry: loc.entryId, field: loc.fieldKey });
  return { status: 'ok', entry: loc.entryId, field: loc.fieldKey, summary: after.summary, problems: after.problems.length };
}

function dedupeNotes(list: DbDesignNote[]): DbDesignNote[] {
  const seen = new Set<string>();
  const out: DbDesignNote[] = [];
  for (const n of list) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
  }
  return out;
}

export function renderSet(d: Awaited<ReturnType<typeof setDesign>>) {
  if ((d as { dryRun?: boolean }).dryRun) {
    const w = (d as unknown as { wouldSet: { tables: number; notes: number; aiNotes: number; dialect: string } }).wouldSet;
    const ai = w.aiNotes ? ` / ${w.aiNotes} 条 AI 评论` : '';
    return `试运行（未落盘）：将写入 ${w.tables} 表 / ${w.notes} 条用户评论${ai}（${w.dialect}）`;
  }
  const ok = d as { summary: string; problems: number };
  return `已写入设计：${ok.summary}${ok.problems ? ` · ${ok.problems} 个问题（dbdesign get 看明细）` : ' · 无问题'}`;
}

/**
 * 追加一条评论（挂在表上、列上，或整张设计上）。
 *
 * 默认写**用户评论**（`notes`）；`--ai` 写**AI 评论**（`aiNotes`）——两者是不同 JSON 字段
 * （任务 #143），AI 留痕不得混进用户评论。id 前缀也分开（`n…` / `a…`），跨字段不会撞。
 */
export async function addNote(ctx: {
  entry?: string; field?: string; text?: string; table?: string; column?: string; ai?: boolean; 'dry-run'?: boolean;
} = {}) {
  const text = String(ctx.text ?? '').trim();
  if (!text) throw badInput('缺少 --text（评论内容）');
  const kind = ctx.ai === true ? 'ai' : 'user';
  const loc = await locate(ctx.entry, ctx.field);
  const tableId = String(ctx.table ?? '').trim();
  const columnId = String(ctx.column ?? '').trim();
  if (tableId && !loc.doc.tables.some((t) => t.id === tableId)) {
    throw notFound(`设计里没有表 id「${tableId}」——现有：${loc.doc.tables.map((t) => t.id).join('、') || '（没有表）'}`);
  }
  if (columnId) {
    const table = loc.doc.tables.find((t) => t.id === tableId);
    if (!table || !table.columns.some((c) => c.id === columnId)) {
      throw notFound(`表「${tableId || '（未指定）'}」里没有列 id「${columnId}」`);
    }
  }
  const note: DbDesignNote = {
    id: `${kind === 'ai' ? 'a' : 'n'}${Date.now().toString(36)}`,
    text: text.slice(0, 4000),
    ...(tableId ? { tableId } : {}),
    ...(columnId ? { columnId } : {}),
    at: new Date().toISOString(),
  };
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey, kind, wouldAdd: note };
  }
  const next: DbDesignDoc = kind === 'ai'
    ? { ...loc.doc, aiNotes: [...loc.doc.aiNotes, note], updatedAt: note.at }
    : { ...loc.doc, notes: [...loc.doc.notes, note], updatedAt: note.at };
  const def = { key: loc.fieldKey, label: loc.fieldLabel, type: 'dbdesign' } as FieldDef;
  const value = behaviorOf('dbdesign').coerce(def, next);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
  return {
    status: 'ok', entry: loc.entryId, field: loc.fieldKey, kind, note,
    total: next.notes.length + next.aiNotes.length,
  };
}

export function renderAddNote(d: Awaited<ReturnType<typeof addNote>>) {
  const label = (d as { kind?: string }).kind === 'ai' ? 'AI 评论' : '评论';
  if ((d as { dryRun?: boolean }).dryRun) {
    const n = (d as unknown as { wouldAdd: DbDesignNote }).wouldAdd;
    return `试运行（未落盘）：将追加${label}「${n.text}」`;
  }
  const ok = d as { note: DbDesignNote; total: number };
  return `已追加${label}（共 ${ok.total} 条）：${ok.note.text}`;
}

/** 导出 DDL：CLI 打印（--json 给结构），面板把 SQL 显示在 Peek 里。 */
export async function exportDesign(ctx: {
  entry?: string; field?: string; dialect?: string; drop?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  const dialect = ctx.dialect === undefined || ctx.dialect === '' ? undefined : String(ctx.dialect).trim() as DbDesignDialect;
  if (dialect !== undefined && !(DBDESIGN_DIALECTS as readonly string[]).includes(dialect)) {
    throw badInput(`--dialect 只能是 ${DBDESIGN_DIALECTS.join(' / ')}，收到「${ctx.dialect}」`);
  }
  const result = exportDdl(loc.doc, { dialect, drop: ctx.drop === true });
  return {
    entry: loc.entryId,
    entryTitle: loc.entryTitle,
    field: loc.fieldKey,
    fieldLabel: loc.fieldLabel,
    dialect: result.dialect,
    dialectLabel: DIALECT_LABELS[result.dialect],
    sql: result.sql,
    warnings: result.warnings,
    tables: result.tables,
    columns: result.columns,
  };
}

export function renderExport(d: Awaited<ReturnType<typeof exportDesign>>) {
  const head = `-- ${d.entryTitle} · ${d.fieldLabel} · ${d.dialectLabel} · ${d.tables} 表 / ${d.columns} 列`;
  const warns = d.warnings.length ? `\n-- 警告：${d.warnings.join('；')}` : '';
  return `${head}${warns}\n${d.sql}`;
}

/**
 * 从 SQL 建表语句生成设计（DB 结构生成）：识别成草图后写回字段，替换现有画布。
 *
 * 任务 #137 起识别走 **AST**（`shared/fields/dbdesign/sql.ts`，node-sql-parser）：
 * 建表 / 改表 / 注释 / 唯一索引都认，不再只切 `CREATE TABLE`。导入后按外键方向
 * **自动布局**（dagre），AI 打开就拿到一张能读的图；`--layout none` 可关掉。
 */
export async function importDesign(ctx: {
  entry?: string; field?: string; sql?: string; dialect?: string; layout?: string; 'dry-run'?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  if (ctx.sql === undefined || ctx.sql === null || String(ctx.sql).trim() === '') {
    throw badInput('缺少 --sql（CREATE TABLE 语句，或 @file.sql 的内容）');
  }
  const dialect = ctx.dialect === undefined || ctx.dialect === '' ? loc.doc.dialect : String(ctx.dialect).trim() as DbDesignDialect;
  if (!(DBDESIGN_DIALECTS as readonly string[]).includes(dialect)) {
    throw badInput(`--dialect 只能是 ${DBDESIGN_DIALECTS.join(' / ')}，收到「${ctx.dialect}」`);
  }
  const layoutArg = String(ctx.layout ?? 'auto').trim().toLowerCase();
  if (!['auto', 'none', 'lr', 'tb'].includes(layoutArg)) {
    throw badInput('--layout 只能是 auto / lr / tb / none');
  }
  const { doc: parsed, warnings, stats } = parseSqlDesign(String(ctx.sql), dialect);
  const doc = layoutArg === 'none'
    ? parsed
    : layoutDesign(parsed, { direction: layoutArg === 'tb' ? 'TB' : 'LR' });
  const columnCount = doc.tables.reduce((n, t) => n + t.columns.length, 0);
  if (ctx['dry-run']) {
    return {
      status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey,
      wouldImport: { tables: doc.tables.length, columns: columnCount },
      warnings, stats,
    };
  }
  const def = { key: loc.fieldKey, label: loc.fieldLabel, type: 'dbdesign' } as FieldDef;
  const value = behaviorOf('dbdesign').coerce(def, doc);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
  const after = await getDesign({ entry: loc.entryId, field: loc.fieldKey });
  return {
    status: 'ok', entry: loc.entryId, field: loc.fieldKey,
    tables: after.tables.length, columns: columnCount,
    warnings, stats, problems: after.problems.length,
  };
}

export function renderImport(d: Awaited<ReturnType<typeof importDesign>>) {
  if ((d as { dryRun?: boolean }).dryRun) {
    const w = (d as unknown as { wouldImport: { tables: number; columns: number } }).wouldImport;
    const s = (d as unknown as { stats: { foreignKeys: number; comments: number } }).stats;
    return `试运行（未落盘）：将导入 ${w.tables} 表 / ${w.columns} 列 / ${s.foreignKeys} 个外键 / ${s.comments} 条注释`;
  }
  const ok = d as { tables: number; columns: number; warnings: string[]; problems: number };
  const warn = ok.warnings.length ? `\n解析提示：${ok.warnings.join('；')}` : '';
  return `已导入 ${ok.tables} 表 / ${ok.columns} 列${warn}\n问题 ${ok.problems}：dbdesign get 看明细`;
}

/**
 * 只读解析：SQL → 画布值（不落盘）。面板的「从 SQL 生成」先调它拿预览与完整草图。
 *
 * 为什么不把 AST 解析放前端：node-sql-parser 的每个方言构建约 300KB，面板首屏不该为
 * 「偶尔导入一次」付这份体积；而预览与真正导入必须是**同一个解析器**，否则会出现
 * 「预览 5 张表、导入 3 张表」这种最难查的分歧。
 */
export async function parseDesign(ctx: {
  sql?: string; dialect?: string; layout?: string;
} = {}) {
  if (ctx.sql === undefined || ctx.sql === null || String(ctx.sql).trim() === '') {
    throw badInput('缺少 --sql（SQL 文本，或 @file.sql）');
  }
  const dialect = String(ctx.dialect ?? 'postgresql').trim() as DbDesignDialect;
  if (!(DBDESIGN_DIALECTS as readonly string[]).includes(dialect)) {
    throw badInput(`--dialect 只能是 ${DBDESIGN_DIALECTS.join(' / ')}，收到「${ctx.dialect}」`);
  }
  const layoutArg = String(ctx.layout ?? 'auto').trim().toLowerCase();
  if (!['auto', 'none', 'lr', 'tb'].includes(layoutArg)) {
    throw badInput('--layout 只能是 auto / lr / tb / none');
  }
  const result = parseSqlDesign(String(ctx.sql), dialect);
  const doc = layoutArg === 'none'
    ? result.doc
    : layoutDesign(result.doc, { direction: layoutArg === 'tb' ? 'TB' : 'LR' });
  return {
    dialect,
    doc,
    warnings: result.warnings,
    stats: result.stats,
    tables: doc.tables.length,
    columns: doc.tables.reduce((n, t) => n + t.columns.length, 0),
  };
}

export function renderParse(d: Awaited<ReturnType<typeof parseDesign>>) {
  const head = `识别到 ${d.tables} 表 / ${d.columns} 列 / ${d.stats.foreignKeys} 个外键 / ${d.stats.comments} 条注释（${d.dialect}）`;
  const warns = d.warnings.length ? `\n提示：${d.warnings.join('；')}` : '';
  const tables = d.doc.tables.map((t) => `  ${t.name}（${t.columns.length} 列）`).join('\n');
  return `${head}${warns}${tables ? `\n${tables}` : ''}`;
}

/**
 * 按外键方向自动排布（任务 #137）：坐标写回值，和手动拖表是同一份数据。
 *
 * 为什么做成 action 而不是只在面板里加个按钮：AI 用 `dbdesign set` 写进来的图坐标
 * 往往是随手给的（全 0 或一条线），agent 也需要一条命令把图摆正——
 * 面板按钮与 CLI 走同一条 service，不各写一份布局。
 */
export async function layoutDesignDoc(ctx: {
  entry?: string; field?: string; direction?: string; 'dry-run'?: boolean;
} = {}) {
  const loc = await locate(ctx.entry, ctx.field);
  const direction = String(ctx.direction ?? 'lr').trim().toLowerCase();
  if (!['lr', 'tb'].includes(direction)) throw badInput('--direction 只能是 lr / tb');
  const next = layoutDesign(loc.doc, { direction: direction === 'tb' ? 'TB' : 'LR' });
  const moved = next.tables.filter((t, i) => t.x !== loc.doc.tables[i]?.x || t.y !== loc.doc.tables[i]?.y).length;
  if (ctx['dry-run']) {
    return { status: 'skipped', dryRun: true, entry: loc.entryId, field: loc.fieldKey, wouldMove: moved, direction };
  }
  const def = { key: loc.fieldKey, label: loc.fieldLabel, type: 'dbdesign' } as FieldDef;
  const value = behaviorOf('dbdesign').coerce(def, next);
  await mutateStore((s) => {
    const e = s.entries.find((x) => x.id === loc.entryId);
    if (!e) throw notFound(`条目已不存在: ${loc.entryId}`);
    e.values[loc.fieldKey] = value;
  });
  return { status: 'ok', entry: loc.entryId, field: loc.fieldKey, moved, direction, tables: next.tables.length };
}

export function renderLayout(d: Awaited<ReturnType<typeof layoutDesignDoc>>) {
  if ((d as { dryRun?: boolean }).dryRun) {
    const dry = d as unknown as { wouldMove: number; direction: string };
    return `试运行（未落盘）：将重排 ${dry.wouldMove} 张表（${dry.direction}）`;
  }
  const ok = d as { moved: number; direction: string; tables: number };
  return `已自动布局：${ok.tables} 张表（${ok.direction}），${ok.moved} 张位置有变化`;
}
