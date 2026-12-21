// dbdesign（数据库设计画布）的**唯一数据契约**：解析、归一、问题清单、DDL 导出。
//
// 一份值 = 一张设计图：表（位置 + 列）、列上的外键引用、以及挂在表/列上的评论。
// 三件事刻意写在一起：
//   ① **画布坐标住在值里**（table.x / table.y）——AI 写进来的图打开就在原处，
//      不依赖面板的本地状态；拖完表位置会写回值，所以人和 AI 看到的是同一张图。
//   ② **关系由列上的 `ref` 派生**（引用哪张表的哪一列），不另存一张边表——
//      两边各存一份必然漂移；删列时引用它的列会在 problems 里报出来。
//   ③ **评论是追加的、带时间的**，可以挂在表上（tableId）或列上（tableId + columnId）。
//      用户评论住 `notes`（要求，优先级最高），AI 生成的评论住 `aiNotes`——两个独立
//      JSON 字段（任务 #143），互不混放；AI 用 `dbdesign get` 读人写的批注并据此修图。
//
// 本文件零依赖（浏览器会打包 src/shared/**）：DDL 生成是纯字符串拼接。
import type {
  DbDesignColumn, DbDesignDoc, DbDesignNote, DbDesignNoteKind, DbDesignTable, DbDesignDialect,
} from '../types.ts';

export const DBDESIGN_SCHEMA = 'nx-sk/dbdesign@1';

/** 上限：防一份失控的值把面板和 DDL 一起拖死。 */
export const DBDESIGN_MAX_TABLES = 200;
export const DBDESIGN_MAX_COLUMNS = 400;
export const DBDESIGN_MAX_NOTES = 500;
export const DBDESIGN_MAX_TEXT = 20_000;

export const DBDESIGN_DIALECTS: readonly DbDesignDialect[] = ['postgresql', 'mysql'];

export const DIALECT_LABELS: Record<DbDesignDialect, string> = {
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
};

function str(v: unknown, max = DBDESIGN_MAX_TEXT): string {
  if (v === null || v === undefined) return '';
  return String(v).slice(0, max);
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function dialectOf(v: unknown): DbDesignDialect {
  return v === 'mysql' ? 'mysql' : 'postgresql';
}

/** 一张表的默认位置（新表按网格铺开，避免叠在一起）。 */
export function defaultTablePos(index: number): { x: number; y: number } {
  return { x: 40 + (index % 3) * 320, y: 40 + Math.floor(index / 3) * 260 };
}

function parseColumn(raw: unknown, tableId: string, index: number): DbDesignColumn | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = str(o.name, 200).trim();
  if (!name) return null;
  const refRaw = o.ref && typeof o.ref === 'object' && !Array.isArray(o.ref) ? o.ref as Record<string, unknown> : null;
  const refTable = refRaw ? str(refRaw.table, 200).trim() : '';
  const refColumn = refRaw ? str(refRaw.column, 200).trim() : '';
  const onDelete = refRaw ? str(refRaw.onDelete, 40).trim().toUpperCase() : '';
  const onUpdate = refRaw ? str(refRaw.onUpdate, 40).trim().toUpperCase() : '';
  return {
    id: str(o.id, 64).trim() || `${tableId}.c${index + 1}`,
    name,
    type: str(o.type, 100).trim() || 'text',
    ...(o.pk === true ? { pk: true } : {}),
    ...(o.nullable === false ? { nullable: false } : {}),
    ...(o.unique === true ? { unique: true } : {}),
    ...(str(o.default, 500) ? { default: str(o.default, 500) } : {}),
    ...(str(o.comment, 2000) ? { comment: str(o.comment, 2000) } : {}),
    ...(refTable && refColumn ? {
      ref: {
        table: refTable,
        column: refColumn,
        ...(onDelete ? { onDelete } : {}),
        ...(onUpdate ? { onUpdate } : {}),
      },
    } : {}),
  };
}

function parseTable(raw: unknown, index: number): DbDesignTable | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = str(o.name, 200).trim();
  if (!name) return null;
  const id = str(o.id, 64).trim() || `t${index + 1}`;
  const columns = (Array.isArray(o.columns) ? o.columns : [])
    .slice(0, DBDESIGN_MAX_COLUMNS)
    .map((c, i) => parseColumn(c, id, i))
    .filter((c): c is DbDesignColumn => c !== null);
  const pos = defaultTablePos(index);
  // 复合唯一约束（任务 #138）：列名列表，2 列以上才有意义；单列唯一已经由列的 unique 表达。
  const uniqueRaw = Array.isArray(o.uniqueKeys) ? o.uniqueKeys : [];
  const uniqueKeys = uniqueRaw
    .map((k) => (Array.isArray(k) ? k : [])
      .map((n) => str(n, 200).trim())
      .filter(Boolean))
    .filter((cols) => cols.length > 1);
  return {
    id,
    name,
    x: num(o.x, pos.x),
    y: num(o.y, pos.y),
    columns,
    ...(uniqueKeys.length ? { uniqueKeys } : {}),
    ...(str(o.comment, 2000) ? { comment: str(o.comment, 2000) } : {}),
    ...(str(o.color, 40) ? { color: str(o.color, 40) } : {}),
  };
}

function parseNote(raw: unknown, index: number, kind: DbDesignNoteKind = 'user'): DbDesignNote | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const text = str(o.text, 4000).trim();
  if (!text) return null;
  return {
    id: str(o.id, 64).trim() || `${kind === 'ai' ? 'a' : 'n'}${index + 1}`,
    text,
    ...(str(o.tableId, 64).trim() ? { tableId: str(o.tableId, 64).trim() } : {}),
    ...(str(o.columnId, 64).trim() ? { columnId: str(o.columnId, 64).trim() } : {}),
    ...(str(o.at, 40).trim() ? { at: str(o.at, 40).trim() } : {}),
  };
}

function parseNoteList(raw: unknown, kind: DbDesignNoteKind): DbDesignNote[] {
  return (Array.isArray(raw) ? raw : [])
    .slice(-DBDESIGN_MAX_NOTES)
    .map((n, i) => parseNote(n, i, kind))
    .filter((n): n is DbDesignNote => n !== null);
}

/** 任意输入 → DbDesignDoc；空 / 坏输入给空文档，不抛（读侧不能因为一条坏值把条目打挂）。 */
export function parseDbDesign(raw: unknown): DbDesignDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return blankDesign();
    try { value = JSON.parse(text); } catch { return blankDesign(); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return blankDesign();
  const o = value as Record<string, unknown>;
  const tables = (Array.isArray(o.tables) ? o.tables : [])
    .slice(0, DBDESIGN_MAX_TABLES)
    .map(parseTable)
    .filter((t): t is DbDesignTable => t !== null);
  return {
    v: 1,
    schema: DBDESIGN_SCHEMA,
    dialect: dialectOf(o.dialect),
    tables,
    notes: parseNoteList(o.notes, 'user'),
    aiNotes: parseNoteList(o.aiNotes, 'ai'),
    ...(str(o.title, 200).trim() ? { title: str(o.title, 200).trim() } : {}),
    ...(str(o.updatedAt, 40).trim() ? { updatedAt: str(o.updatedAt, 40).trim() } : {}),
  };
}

export function blankDesign(dialect: DbDesignDialect = 'postgresql'): DbDesignDoc {
  return { v: 1, schema: DBDESIGN_SCHEMA, dialect, tables: [], notes: [], aiNotes: [] };
}

/** 有没有值得落盘的内容：一张表都没有、也没有任何评论 = 空（coerce 成 null）。 */
export function dbDesignHasContent(doc: DbDesignDoc): boolean {
  return doc.tables.length > 0 || doc.notes.length > 0 || doc.aiNotes.length > 0;
}

/** 模板 / 列表摘要：一行讲清这是什么。 */
export function dbDesignSummary(doc: DbDesignDoc): string {
  const title = doc.title?.trim() || '未命名设计';
  const columns = doc.tables.reduce((n, t) => n + t.columns.length, 0);
  // 用户评论与 AI 评论分开计数（任务 #143）：不混成一个数字，读的人一眼看出各有多少。
  return `${title} · ${doc.tables.length} 表 / ${columns} 列${doc.notes.length ? ` / ${doc.notes.length} 条评论` : ''}${doc.aiNotes.length ? ` / ${doc.aiNotes.length} 条 AI 评论` : ''}`;
}

/** CLI / 模板的人读行。 */
export function formatDbDesign(doc: DbDesignDoc): string[] {
  const lines = [`${dbDesignSummary(doc)} · ${DIALECT_LABELS[doc.dialect]}`];
  for (const t of doc.tables) {
    lines.push(`  ${t.name}（${t.columns.length} 列）${t.comment ? ` — ${t.comment}` : ''}`);
    for (const c of t.columns) {
      const flags = [c.pk ? 'PK' : '', c.nullable === false ? 'NOT NULL' : '', c.unique ? 'UNIQUE' : '']
        .filter(Boolean).join(' ');
      // 外键目标 + 级联动作（任务 #137）：`→ users.id ON DELETE CASCADE`。
      const fk = c.ref
        ? ` → ${refTargetName(doc, c.ref)}${c.ref.onDelete ? ` ON DELETE ${c.ref.onDelete}` : ''}${c.ref.onUpdate ? ` ON UPDATE ${c.ref.onUpdate}` : ''}`
        : '';
      lines.push(`    ${c.name} ${c.type}${flags ? ` ${flags}` : ''}${fk}`);
    }
  }
  const notes = doc.notes.slice(-10);
  if (notes.length) {
    lines.push(`用户评论（最近 ${notes.length} 条）:`);
    for (const n of notes) lines.push(`  [${n.at || '—'}] ${noteScopeLabel(doc, n)} ${n.text}`);
  }
  const aiNotes = doc.aiNotes.slice(-10);
  if (aiNotes.length) {
    lines.push(`AI 评论（最近 ${aiNotes.length} 条）:`);
    for (const n of aiNotes) lines.push(`  [${n.at || '—'}] ${noteScopeLabel(doc, n)} ${n.text}`);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// 查询与问题清单
// ---------------------------------------------------------------------------

export function tableById(doc: DbDesignDoc, id: string): DbDesignTable | null {
  return doc.tables.find((t) => t.id === id) || null;
}

export function columnById(doc: DbDesignDoc, id: string): { table: DbDesignTable; column: DbDesignColumn } | null {
  for (const table of doc.tables) {
    const column = table.columns.find((c) => c.id === id);
    if (column) return { table, column };
  }
  return null;
}

/** 外键引用的人读目标（表名.列名）；目标不存在时原样给 id，让问题清单去解释。 */
export function refTargetName(doc: DbDesignDoc, ref: { table: string; column: string }): string {
  const table = tableById(doc, ref.table);
  if (!table) return `${ref.table}.${ref.column}`;
  const column = table.columns.find((c) => c.id === ref.column);
  return `${table.name}.${column ? column.name : ref.column}`;
}

/** 一条评论挂在哪：表级 / 列级 / 整张设计。 */
export function noteScopeLabel(doc: DbDesignDoc, note: DbDesignNote): string {
  if (note.tableId) {
    const table = tableById(doc, note.tableId);
    const tableName = table ? table.name : note.tableId;
    if (note.columnId && table) {
      const column = table.columns.find((c) => c.id === note.columnId);
      return `${tableName}.${column ? column.name : note.columnId}`;
    }
    return tableName;
  }
  return '整张设计';
}

/**
 * 按表 / 列过滤评论。`kind` 默认 `'user'`（`notes`，保持旧调用口径）；`'ai'` 读 `aiNotes`。
 * 两类评论是不同 JSON 字段（任务 #143），过滤只是选数组，从不混在一起。
 */
export function notesFor(
  doc: DbDesignDoc,
  tableId?: string | null,
  columnId?: string | null,
  kind: DbDesignNoteKind = 'user',
): DbDesignNote[] {
  const list = kind === 'ai' ? doc.aiNotes : doc.notes;
  return list.filter((n) => {
    if (tableId && n.tableId !== tableId) return false;
    if (columnId && n.columnId !== columnId) return false;
    return true;
  });
}

export interface DbDesignProblem {
  kind: 'duplicate-table' | 'duplicate-column' | 'bad-ref' | 'no-columns' | 'bad-name';
  tableId?: string;
  columnId?: string;
  message: string;
}
/** 设计的问题清单：DDL 能不能生成得对，先看这里。导出时同一条判据给出 warnings。 */
export function dbDesignProblems(doc: DbDesignDoc): DbDesignProblem[] {
  const out: DbDesignProblem[] = [];
  const seenTables = new Map<string, string>();
  for (const t of doc.tables) {
    const key = t.name.toLowerCase();
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(t.name)) {
      out.push({ kind: 'bad-name', tableId: t.id, message: `表名「${t.name}」不是合法标识符（字母/下划线开头）` });
    }
    if (seenTables.has(key)) {
      out.push({ kind: 'duplicate-table', tableId: t.id, message: `表名「${t.name}」重复` });
    } else {
      seenTables.set(key, t.id);
    }
    if (!t.columns.length) out.push({ kind: 'no-columns', tableId: t.id, message: `表「${t.name}」没有列` });
    const seenCols = new Set<string>();
    for (const c of t.columns) {
      const ck = c.name.toLowerCase();
      if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(c.name)) {
        out.push({ kind: 'bad-name', tableId: t.id, columnId: c.id, message: `${t.name}.${c.name} 不是合法标识符` });
      }
      if (seenCols.has(ck)) {
        out.push({ kind: 'duplicate-column', tableId: t.id, columnId: c.id, message: `${t.name}.${c.name} 列名重复` });
      }
      seenCols.add(ck);
      if (c.ref) {
        const target = tableById(doc, c.ref.table);
        if (!target || !target.columns.some((x) => x.id === c.ref!.column)) {
          out.push({
            kind: 'bad-ref', tableId: t.id, columnId: c.id,
            message: `${t.name}.${c.name} 引用的 ${refTargetName(doc, c.ref)} 不存在`,
          });
        }
      }
    }
    // 复合唯一里引用了不存在的列（改过列名就会这样）：DDL 里会被静默跳过，所以这里报出来。
    for (const cols of t.uniqueKeys ?? []) {
      const missing = cols.filter((n) => !t.columns.some((c) => c.name === n));
      if (missing.length) {
        out.push({ kind: 'bad-name', tableId: t.id, message: `${t.name} 的复合唯一约束引用了不存在的列：${missing.join('、')}` });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// DDL 导出（PostgreSQL / MySQL）
// ---------------------------------------------------------------------------

function quoteIdent(name: string, dialect: DbDesignDialect): string {
  if (dialect === 'mysql') return `\`${name.replace(/`/g, '``')}\``;
  return `"${name.replace(/"/g, '""')}"`;
}

function quoteLiteral(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}

/** 跨方言等价替换：只收「换个方言就一定不合法」的常见写法（大小写不敏感匹配整体）。 */
const DIALECT_TYPE_MAP: Record<DbDesignDialect, Record<string, string>> = {
  postgresql: {
    'tinyint(1)': 'boolean', tinyint: 'smallint', datetime: 'timestamp', blob: 'bytea',
    'double': 'double precision', 'int unsigned': 'bigint',
  },
  mysql: {
    bigserial: 'bigint AUTO_INCREMENT',
    serial: 'int AUTO_INCREMENT',
    jsonb: 'json',
    timestamptz: 'datetime',
    "timestamp with time zone": 'datetime',
    uuid: 'char(36)',
    boolean: 'tinyint(1)',
    bool: 'tinyint(1)',
    bytea: 'blob',
    'double precision': 'double',
    'int unsigned': 'bigint',
  },
};

const DIALECT_DEFAULT_MAP: Record<DbDesignDialect, Record<string, string>> = {
  postgresql: {},
  mysql: {
    'now()': 'CURRENT_TIMESTAMP',
    'current_timestamp()': 'CURRENT_TIMESTAMP',
    'gen_random_uuid()': '(uuid())',
    'true': '1',
    'false': '0',
  },
};

function mapType(type: string, dialect: DbDesignDialect): string {
  const key = type.trim().toLowerCase().replace(/\s+/g, ' ');
  return DIALECT_TYPE_MAP[dialect][key] ?? type;
}

function mapDefault(value: string, dialect: DbDesignDialect): string {
  const key = value.trim().toLowerCase();
  return DIALECT_DEFAULT_MAP[dialect][key] ?? value;
}

export interface DdlOptions {
  dialect?: DbDesignDialect;
  /** 先给 DROP TABLE IF EXISTS（重建场景）。 */
  drop?: boolean;
}

export interface DdlResult {
  dialect: DbDesignDialect;
  sql: string;
  warnings: string[];
  tables: number;
  columns: number;
}

/**
 * 生成建表语句。
 *
 * 方言差异在四处：标识符引号、表选项、注释、以及**少数常见写法的等价替换**
 * （`DIALECT_TYPE_MAP` / `DIALECT_DEFAULT_MAP`）：`bigserial` 在 MySQL 里写成
 * `bigint AUTO_INCREMENT`，`now()` 写成 `CURRENT_TIMESTAMP`。这张表刻意只收
 * 「跨方言一定会出错的写法」，其余类型原样输出——类型文本是设计者写的，不做全量映射。
 */
export function exportDdl(doc: DbDesignDoc, options: DdlOptions = {}): DdlResult {
  const dialect = options.dialect ? dialectOf(options.dialect) : doc.dialect;
  const warnings = dbDesignProblems(doc).map((p) => p.message);
  const lines: string[] = [];

  lines.push(`-- ${doc.title?.trim() || 'nx-sk db design'} · ${DIALECT_LABELS[dialect]}`);
  lines.push('');

  if (options.drop) {
    for (const t of [...doc.tables].reverse()) {
      lines.push(`DROP TABLE IF EXISTS ${quoteIdent(t.name, dialect)};`);
    }
    if (doc.tables.length) lines.push('');
  }

  for (const t of doc.tables) {
    const parts: string[] = [];
    // 复合主键：两列以上都标 pk 时收成一条表级 PRIMARY KEY（任务 #137）。
    // 每列各写一个 PRIMARY KEY 在两种方言里都是非法 SQL，而「联合主键」恰恰是关联表最常见的形状。
    const pkColumns = t.columns.filter((c) => c.pk);
    const compositePk = pkColumns.length > 1;
    for (const c of t.columns) {
      let line = `  ${quoteIdent(c.name, dialect)} ${mapType(c.type, dialect)}`;
      if (c.pk && !compositePk) line += ' PRIMARY KEY';
      if (c.nullable === false) line += ' NOT NULL';
      if (c.unique && !c.pk) line += ' UNIQUE';
      if (c.default) line += ` DEFAULT ${mapDefault(c.default, dialect)}`;
      if (dialect === 'mysql' && c.comment) line += ` COMMENT ${quoteLiteral(c.comment)}`;
      parts.push(line);
    }
    if (compositePk) {
      parts.push(`  PRIMARY KEY (${pkColumns.map((c) => quoteIdent(c.name, dialect)).join(', ')})`);
    }
    // 复合唯一（任务 #138）：列名在值里存的是名字，导出时跳过已经不存在的列（问题清单会报）。
    for (const cols of t.uniqueKeys ?? []) {
      const names = cols.filter((n) => t.columns.some((c) => c.name === n));
      if (names.length < 2) continue;
      const keyName = `uq_${t.name}_${names.join('_')}`.slice(0, 60);
      parts.push(`  CONSTRAINT ${quoteIdent(keyName, dialect)} UNIQUE (${names.map((n) => quoteIdent(n, dialect)).join(', ')})`);
    }
    for (const c of t.columns) {
      if (!c.ref) continue;
      const target = tableById(doc, c.ref.table);
      const targetCol = target?.columns.find((x) => x.id === c.ref!.column);
      if (!target || !targetCol) continue; // 已在 warnings 里报过
      const fkName = `fk_${t.name}_${c.name}`.slice(0, 60);
      const actions = `${c.ref.onDelete ? ` ON DELETE ${c.ref.onDelete}` : ''}${c.ref.onUpdate ? ` ON UPDATE ${c.ref.onUpdate}` : ''}`;
      parts.push(
        `  CONSTRAINT ${quoteIdent(fkName, dialect)} FOREIGN KEY (${quoteIdent(c.name, dialect)})`
        + ` REFERENCES ${quoteIdent(target.name, dialect)} (${quoteIdent(targetCol.name, dialect)})${actions}`,
      );
    }
    const tail = dialect === 'mysql'
      ? ` ENGINE=InnoDB DEFAULT CHARSET=utf8mb4${t.comment ? ` COMMENT=${quoteLiteral(t.comment)}` : ''}`
      : '';
    lines.push(`CREATE TABLE ${quoteIdent(t.name, dialect)} (`);
    lines.push(parts.length ? parts.join(',\n') : '  -- 这张表还没有列');
    lines.push(`)${tail};`);
    lines.push('');
    if (dialect === 'postgresql') {
      if (t.comment) lines.push(`COMMENT ON TABLE ${quoteIdent(t.name, dialect)} IS ${quoteLiteral(t.comment)};`);
      for (const c of t.columns) {
        if (!c.comment) continue;
        lines.push(`COMMENT ON COLUMN ${quoteIdent(t.name, dialect)}.${quoteIdent(c.name, dialect)} IS ${quoteLiteral(c.comment)};`);
      }
      if (t.comment || t.columns.some((c) => c.comment)) lines.push('');
    }
  }

  return {
    dialect,
    sql: lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    warnings,
    tables: doc.tables.length,
    columns: doc.tables.reduce((n, t) => n + t.columns.length, 0),
  };
}

// ---------------------------------------------------------------------------
// SQL → 设计（DB 结构生成）
// ---------------------------------------------------------------------------

/**
 * 从建表语句里读出一个草图（只解析 `CREATE TABLE`：列定义、主键、NOT NULL、UNIQUE、
 * DEFAULT、COMMENT、FOREIGN KEY）。它是**草图**而非完整 SQL AST：
 *   · 不执行 SQL、不连库，纯字符串解析——本地工具不该有机会跑到用户的数据库；
 *   · 不认识的约束跳过并给出 warnings，宁可漏也不猜错；
 *   · 生成的 doc 走 `parseDbDesign` 收口，和手画的图是同一种值。
 *
 * 与导出互为逆操作的一部分：`dbdesign export` 出来的 SQL 再 `importSql` 回来，
 * 表/列/外键都能对上，方便 agent 把现有库搬进画布。
 */
export interface SqlImportResult {
  doc: DbDesignDoc;
  warnings: string[];
}

function stripQuote(name: string): string {
  const s = name.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith('`') && s.endsWith('`'))) return s.slice(1, -1);
  return s;
}

/** 按顶层逗号切列定义（括号内的逗号属于类型，如 varchar(255) / decimal(10,2)）。 */
function splitDefs(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      // MySQL 反引号标识符用 `` 转义；SQL 字符串用 '' 转义。
      if (ch === quote && body[i + 1] === quote) { cur += body[i + 1]; i += 1; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') { depth += 1; cur += ch; continue; }
    if (ch === ')') { depth -= 1; cur += ch; continue; }
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 从可能的限定名里取最后一段：`public.users` / `dbo.users` → users。 */
function shortName(name: string): string {
  return stripQuote(name).split('.').pop() || name;
}

export function importDbDesignSql(raw: string, dialect: DbDesignDialect = 'postgresql'): SqlImportResult {
  const text = String(raw ?? '');
  const warnings: string[] = [];
  const doc = blankDesign(dialect);
  // 用 [\s\S]*?  + 最后的 `);` 收尾：列里的 now() / decimal(10,2) / COMMENT \'…\' 都不会提前结束。
  const pattern = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(["`\w.]+)\s*\(([\s\S]*?)\)\s*(?:ENGINE\s*=[^;]*)?;/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const name = shortName(match[1]);
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name)) { warnings.push(`跳过非法表名「${name}」`); continue; }
    const index = doc.tables.length;
    const id = `t${index + 1}`;
    const table: DbDesignTable = { id, name, ...defaultTablePos(index), columns: [] };
    const fks: Array<{ column: string; targetTable: string; targetColumn: string }> = [];
    const pks = new Set<string>();

    for (const def of splitDefs(match[2])) {
      const head = def.trim();
      const upper = head.toUpperCase();
      if (/^(PRIMARY\s+KEY\s*\()/i.test(head)) {
        const inner = /PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(head)?.[1] || '';
        for (const k of inner.split(',')) pks.add(stripQuote(k));
        continue;
      }
      if (upper.startsWith('CONSTRAINT') || upper.startsWith('FOREIGN KEY') || upper.startsWith('UNIQUE') || upper.startsWith('KEY') || upper.startsWith('INDEX')) {
        const fk = /FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(["`\w.]+)\s*\(([^)]*)\)/i.exec(head);
        if (fk) {
          fks.push({ column: stripQuote(fk[1].split(',')[0]), targetTable: shortName(fk[2]), targetColumn: stripQuote(fk[3].split(',')[0]) });
        } else if (upper.startsWith('FOREIGN KEY') || upper.startsWith('CONSTRAINT')) {
          warnings.push(`${name}：跳过未识别的约束「${head.slice(0, 60)}」`);
        }
        continue;
      }
      const col = /^(["`\w]+)\s+([\s\S]+)$/.exec(head);
      if (!col) { warnings.push(`${name}：跳过无法解析的列「${head.slice(0, 60)}」`); continue; }
      const colName = stripQuote(col[1]);
      const rest = col[2].trim();
      const type = (/^[\w]+(?:\([^)]*\))?(?:\s+(?:UNSIGNED|ZEROFILL))?/i.exec(rest)?.[0] || rest.split(/\s/)[0]).trim();
      const column: DbDesignColumn = { id: `${id}.c${table.columns.length + 1}`, name: colName, type };
      if (/PRIMARY\s+KEY/i.test(rest)) column.pk = true;
      if (/NOT\s+NULL/i.test(rest)) column.nullable = false;
      if (/\bUNIQUE\b/i.test(rest)) column.unique = true;
      const defVal = /\bDEFAULT\s+('[^']*'|"[^"]*"|[\w.()+-\/]+)/i.exec(rest)?.[1];
      if (defVal) column.default = defVal;
      const comment = /\bCOMMENT\s+'([^']*)'/i.exec(rest)?.[1];
      if (comment) column.comment = comment;
      table.columns.push(column);
    }

    for (const c of table.columns) if (pks.has(c.name)) c.pk = true;
    // 第二遍：外键只能指向已经建出来的表；ORDER BY 建表顺序自然处理依赖。
    for (const fk of fks) {
      const source = table.columns.find((c) => c.name === fk.column);
      const targetTable = doc.tables.find((t) => t.name.toLowerCase() === fk.targetTable.toLowerCase());
      const targetCol = targetTable?.columns.find((c) => c.name.toLowerCase() === fk.targetColumn.toLowerCase());
      if (source && targetTable && targetCol) source.ref = { table: targetTable.id, column: targetCol.id };
      else warnings.push(`${name}.${fk.column}：外键目标 ${fk.targetTable}.${fk.targetColumn} 不在已解析的表里`);
    }

    if (!table.columns.length) { warnings.push(`表「${name}」没有解析出任何列，已跳过`); continue; }
    doc.tables.push(table);
  }

  doc.title = doc.tables.length ? `${doc.tables.length} 张表（SQL 导入）` : 'SQL 导入';
  const parsed = parseDbDesign(doc);
  return { doc: parsed, warnings };
}
