// SQL → 画布：**基于 AST 的识别**（任务 #137）。
//
// 上一版是手写正则切 `CREATE TABLE`（仍在 `index.ts` 里，作为**兜底**保留）。正则能认出
// 「列 / 主键 / 非空 / 唯一 / 默认 / 注释 / 外键」，但认不出 dump 里真正常见的东西：
// `ALTER TABLE … ADD CONSTRAINT`、`COMMENT ON TABLE/COLUMN`、`CREATE UNIQUE INDEX`、
// 多列主键、数组类型、`ON DELETE CASCADE`。用户第 3 轮的反馈就是「找现成的仓库、把识别做深」。
//
// 做法不是把 drawDB / ChartDB 的源码搬进来（两者都是 **AGPL-3.0**，nx-sk 是 MIT，
// 复制会改变本仓库的许可证），而是用它们同一层的开源库 `node-sql-parser`（Apache-2.0）：
// 把 SQL 解析成 AST，再把 AST 归一成本项目的值契约（`DbDesignDoc`）。
//
// 三条纪律：
//   · **只读不执行**：不连库、不跑 SQL，纯字符串 → AST；
//   · **认不出就退回正则**：AST 抛错时用 `importDbDesignSql` 兜底，并在 warnings 里说清；
//   · **不认识的语句静默跳过**：dump 里满是 `SET` / `SELECT setval` / `CREATE EXTENSION`，
//     逐条报警会把真正的提示淹掉；只有「看起来该认识却没认出来」的语句才进 warnings。
//
// 本文件**只给服务端与测试用**：它 import 了 node-sql-parser（每个方言约 300KB），
// 前端不引它——面板的「从 SQL 生成」走 `POST /api/dbdesign/import --dry-run` 拿预览。
import postgresqlDialect from 'node-sql-parser/build/postgresql.js';
import mysqlDialect from 'node-sql-parser/build/mysql.js';
import { DBDESIGN_SCHEMA, defaultTablePos, importDbDesignSql } from './index.ts';
import type {
  DbDesignColumn, DbDesignDialect, DbDesignDoc, DbDesignTable,
} from '../types.ts';

type Ast = Record<string, any>;

export interface SqlDesignResult {
  doc: DbDesignDoc;
  warnings: string[];
  /** 识别到的语句构成，给 CLI / 面板显示「这次到底认了什么」。 */
  stats: {
    tables: number;
    columns: number;
    foreignKeys: number;
    comments: number;
    uniqueIndexes: number;
    alters: number;
    /** 用正则兜底的语句数（AST 没认出来的 CREATE TABLE）。 */
    regexFallback: number;
    /** 主方言认不出、改用另一方言才认出来的语句数（脚本混着写时常见）。 */
    crossDialect: number;
    ignored: number;
  };
}

function parserFor(dialect: DbDesignDialect) {
  const mod = dialect === 'mysql' ? mysqlDialect : postgresqlDialect;
  return new mod.Parser();
}

/**
 * 按顶层分号切语句。
 *
 * 要照顾三种「分号不算结束」的情况：引号里的（`'a;b'` / `"x;y"` / `` `x;y` ``）、
 * 括号里的（基本不会，但 SQL 函数调用里可能）、以及 PostgreSQL 的 `$$ … $$` 函数体。
 * `--` 行注释与 `/* *​/` 块注释整段丢掉（注释里常有分号）。
 */
export function splitStatements(sql: string, dialect: DbDesignDialect = 'postgresql'): string[] {
  const text = String(sql ?? '');
  const out: string[] = [];
  let cur = '';
  let quote = '';
  let dollar = '';
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (dollar) {
      if (ch === '$' && text.startsWith(dollar, i)) {
        cur += dollar;
        i += dollar.length - 1;
        dollar = '';
        continue;
      }
      cur += ch;
      continue;
    }
    if (quote) {
      cur += ch;
      // MySQL 的字符串里反斜杠是转义符；PG 的 '' 是唯一转义。
      if (dialect === 'mysql' && ch === '\\' && i + 1 < text.length) { cur += next; i += 1; continue; }
      if (ch === quote && next === quote) { cur += next; i += 1; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '-' && next === '-') {
      while (i < text.length && text[i] !== '\n') i += 1;
      cur += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      cur += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '$') {
      // $$ / $tag$ 只认成对出现的美元引号；单个 $ 当普通字符。
      const m = /^\$[A-Za-z_]*\$/.exec(text.slice(i));
      if (m) { dollar = m[0]; cur += m[0]; i += m[0].length - 1; continue; }
    }
    if (ch === '(') { depth += 1; cur += ch; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); cur += ch; continue; }
    if (ch === ';' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// ---------------------------------------------------------------------------
// AST → 值
// ---------------------------------------------------------------------------

/** 列名：MySQL 是字符串，PG 是 `{expr:{type:'default'|'double_quote_string', value}}`。 */
function columnName(ref: unknown): string {
  if (typeof ref === 'string') return ref.trim();
  if (!ref || typeof ref !== 'object') return '';
  const o = ref as Ast;
  if (typeof o.column === 'string') return o.column.trim();
  const inner = o.column?.expr ?? o.column;
  if (inner && typeof inner === 'object' && typeof inner.value === 'string') return inner.value.trim();
  if (typeof inner === 'string') return inner.trim();
  return '';
}

/** 表名：可能是 `{db, table}`、`{table}` 数组、或直接字符串。 */
function tableName(ref: unknown): string {
  if (typeof ref === 'string') return ref.split('.').pop()?.trim() || '';
  if (Array.isArray(ref)) return ref.length ? tableName(ref[0]) : '';
  if (!ref || typeof ref !== 'object') return '';
  const o = ref as Ast;
  if (typeof o.table === 'string') return o.table.trim();
  if (Array.isArray(o.table) && o.table.length) return tableName(o.table[0]);
  return '';
}

/** 值节点 → 原始 SQL 文本（默认值、enum 取值用）。不认识的节点返回空串，不猜。 */
function renderValue(node: unknown): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (typeof node !== 'object') return '';
  const o = node as Ast;
  switch (o.type) {
    case 'single_quote_string':
    case 'double_quote_string':
      return `'${String(o.value ?? '').replace(/'/g, "''")}'`;
    case 'number':
      return String(o.value ?? '');
    case 'bool':
      return o.value ? 'true' : 'false';
    case 'null':
      return 'NULL';
    case 'origin':
      return String(o.value ?? '');
    case 'default':
      return renderValue(o.value);
    case 'function': {
      const name = (Array.isArray(o.name?.name) ? o.name.name : [])
        .map((n: Ast) => String(n?.value ?? '')).join('') || String(o.name?.value ?? '');
      const args = Array.isArray(o.args?.value) ? o.args.value.map(renderValue).filter(Boolean).join(', ') : '';
      return `${name}(${args})`;
    }
    case 'expr_list':
      return (Array.isArray(o.value) ? o.value : []).map(renderValue).filter(Boolean).join(', ');
    case 'binary_expr':
      return `${renderValue(o.left)} ${o.operator ?? ''} ${renderValue(o.right)}`.trim();
    case 'column_ref':
      return columnName(o);
    default:
      return typeof o.value === 'string' ? o.value : '';
  }
}

/** 类型文本：`varchar(64)` / `numeric(10,2)` / `enum('new','paid')` / `text[]` / `bigint unsigned`。 */
function typeText(def: unknown): string {
  if (!def || typeof def !== 'object') return 'text';
  const o = def as Ast;
  const base = String(o.dataType ?? '').trim().toLowerCase();
  if (!base) return 'text';
  // 双引号包住的类型（`"vector(1536)"`）是方言外扩展类型的写法，去掉引号原样保留。
  if (base.startsWith('"') && base.endsWith('"')) {
    return `${base.slice(1, -1)}${o.array && Number(o.array.dimension) > 0 ? '[]'.repeat(Number(o.array.dimension) || 1) : ''}`;
  }
  let text = base;
  if (Array.isArray(o.expr?.value)) text += `(${o.expr.value.map(renderValue).join(', ')})`;
  else if (o.length !== undefined && o.length !== null) {
    text += o.scale === undefined || o.scale === null ? `(${o.length})` : `(${o.length},${o.scale})`;
  }
  const suffix = Array.isArray(o.suffix) ? o.suffix.filter(Boolean).map((s: unknown) => String(s).toLowerCase()) : [];
  // auto_increment 在 MySQL 里由列上的标志处理（导出时映射成 bigserial），不写进类型文本。
  const extra = suffix.filter((s) => s !== 'auto_increment');
  if (extra.length) text += ` ${extra.join(' ')}`;
  if (o.array && Number(o.array.dimension) > 0) text += '[]'.repeat(Number(o.array.dimension) || 1);
  return text;
}

/** 外键动作：`ON DELETE CASCADE` → `CASCADE`（存成大写关键字，导出原样拼回去）。 */
function refActions(refDef: unknown): { onDelete?: string; onUpdate?: string } {
  const out: { onDelete?: string; onUpdate?: string } = {};
  const list = Array.isArray((refDef as Ast)?.on_action) ? (refDef as Ast).on_action as Ast[] : [];
  for (const a of list) {
    const kind = String(a?.type ?? '').toLowerCase();
    const value = String(a?.value?.value ?? a?.value ?? '').toUpperCase();
    if (!value) continue;
    if (kind === 'on delete') out.onDelete = value;
    else if (kind === 'on update') out.onUpdate = value;
  }
  return out;
}

interface PendingRef {
  tableId: string;
  columnId: string;
  columnName: string;
  targetTable: string;
  targetColumn: string;
  onDelete?: string;
  onUpdate?: string;
}

interface PendingComment {
  table: string;
  column?: string;
  text: string;
}

/** 新表（含列）。表级约束（PK / UNIQUE / FK）留给第二遍——外键目标可能还没建出来。 */
function buildTable(st: Ast, index: number, warnings: string[], pending: {
  refs: PendingRef[]; pkCols: Map<string, Set<string>>; uniques: Map<string, string[][]>;
}): DbDesignTable | null {
  const name = tableName(st.table);
  if (!name) return null;
  if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name)) {
    warnings.push(`跳过非法表名「${name}」`);
    return null;
  }
  const id = `t${index + 1}`;
  const table: DbDesignTable = { id, name, ...defaultTablePos(index), columns: [] };

  const defs = Array.isArray(st.create_definitions) ? st.create_definitions as Ast[] : [];
  for (const def of defs) {
    if (def.resource === 'column' || def.column) {
      const colName = columnName(def.column);
      if (!colName) continue;
      const column: DbDesignColumn = {
        id: `${id}.c${table.columns.length + 1}`,
        name: colName,
        type: typeText(def.definition),
      };
      if (def.primary_key || def.definition?.primary_key) column.pk = true;
      if (def.nullable && String(def.nullable.type ?? '').includes('not null')) column.nullable = false;
      if (def.unique === 'unique' || def.unique === true) column.unique = true;
      const defVal = renderValue(def.default_val?.value ?? def.default_val);
      if (defVal && defVal.toUpperCase() !== 'NULL') column.default = defVal;
      const comment = def.comment ? renderValue(def.comment.value) : '';
      if (comment) column.comment = comment.replace(/^'|'$/g, '');
      if (def.auto_increment) {
        // MySQL 的自增：类型 + 标志 → 画布上用 bigserial / serial 表示（导出 MySQL 时再映射回去）。
        const t = column.type.toLowerCase();
        if (t.startsWith('bigint')) column.type = 'bigserial';
        else if (t.startsWith('int') || t.startsWith('integer')) column.type = 'serial';
      }
      table.columns.push(column);
      const refDef = def.reference_definition;
      if (refDef) {
        pending.refs.push({
          tableId: id,
          columnId: column.id,
          columnName: colName,
          targetTable: tableName(refDef.table),
          targetColumn: columnName((Array.isArray(refDef.definition) ? refDef.definition[0] : null)),
          ...refActions(refDef),
        });
      }
      continue;
    }

    if (def.resource === 'constraint' || def.constraint_type) {
      const kind = String(def.constraint_type ?? '').toLowerCase();
      const cols = (Array.isArray(def.definition) ? def.definition : []).map(columnName).filter(Boolean);
      if (kind === 'primary key') {
        pending.pkCols.set(id, new Set([...(pending.pkCols.get(id) ?? []), ...cols]));
      } else if (kind === 'unique' || kind === 'unique key' || kind === 'unique index') {
        pending.uniques.set(id, [...(pending.uniques.get(id) ?? []), cols]);
      } else if (kind.includes('foreign key')) {
        const refDef = def.reference_definition;
        const targetCols = (Array.isArray(refDef?.definition) ? refDef.definition : []).map(columnName).filter(Boolean);
        if (!cols.length || !refDef) continue;
        const source = table.columns.find((c) => c.name === cols[0]);
        if (!source) continue;
        if (cols.length > 1) warnings.push(`${name}：复合外键（${cols.join(', ')}）只保留第一列`);
        pending.refs.push({
          tableId: id,
          columnId: source.id,
          columnName: source.name,
          targetTable: tableName(refDef.table),
          targetColumn: targetCols[0] ?? '',
          ...refActions(refDef),
        });
      }
      // CHECK / INDEX / KEY 不进草图：值里没有对应的东西，硬塞只会造出假字段。
    }
  }

  if (!table.columns.length) {
    warnings.push(`表「${name}」没有解析出任何列，已跳过`);
    return null;
  }
  // MySQL 的表注释住在表选项里（`COMMENT='账号'`），解析器把它给成**带引号的原始串**。
  const options = Array.isArray(st.table_options) ? st.table_options as Ast[] : [];
  for (const opt of options) {
    if (String(opt.keyword ?? '').toLowerCase() !== 'comment') continue;
    const value = typeof opt.value === 'string' ? opt.value : renderValue(opt.value);
    const text = value.replace(/^'|'$/g, '');
    if (text) table.comment = text;
  }
  return table;
}

/** 把挂起的引用落到列上；目标不在已识别的表里就进 warnings（与正则版同一句文案）。 */
function applyRefs(doc: DbDesignDoc, refs: PendingRef[], warnings: string[]): number {
  let applied = 0;
  for (const ref of refs) {
    const table = doc.tables.find((t) => t.id === ref.tableId);
    const column = table?.columns.find((c) => c.id === ref.columnId);
    if (!table || !column) continue;
    const target = doc.tables.find((t) => t.name.toLowerCase() === ref.targetTable.toLowerCase());
    const targetCol = target?.columns.find((c) => c.name.toLowerCase() === ref.targetColumn.toLowerCase());
    if (!target || !targetCol) {
      warnings.push(`${table.name}.${ref.columnName}：外键目标 ${ref.targetTable}.${ref.targetColumn} 不在已解析的表里`);
      continue;
    }
    column.ref = {
      table: target.id,
      column: targetCol.id,
      ...(ref.onDelete ? { onDelete: ref.onDelete } : {}),
      ...(ref.onUpdate ? { onUpdate: ref.onUpdate } : {}),
    };
    applied += 1;
  }
  return applied;
}

/** 把一条语句按正则兜底识别出来的表并进 doc（重新编号，外键按表名重挂）。 */
function adoptRegexTables(doc: DbDesignDoc, statement: string, dialect: DbDesignDialect, warnings: string[]): number {
  // 兜底解析器的模式要求语句以 `;` 收尾（它按 `);` 找建表块），而 splitStatements 已经把分号去掉了。
  const fallback = importDbDesignSql(statement.endsWith(';') ? statement : `${statement};`, dialect);
  if (!fallback.doc.tables.length) return 0;
  let adopted = 0;
  const nameToId = new Map<string, string>();
  for (const t of fallback.doc.tables) {
    if (doc.tables.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) continue;
    const index = doc.tables.length;
    const id = `t${index + 1}`;
    const table: DbDesignTable = {
      ...t,
      id,
      ...defaultTablePos(index),
      columns: t.columns.map((c, i) => ({ ...c, id: `${id}.c${i + 1}` })),
    };
    doc.tables.push(table);
    nameToId.set(t.name.toLowerCase(), id);
    adopted += 1;
  }
  // 兜底表里的外键：目标 id 还是它自己那份文档的编号，按表名换算。
  for (const t of doc.tables) {
    for (const c of t.columns) {
      if (!c.ref) continue;
      const src = fallback.doc.tables.find((x) => x.columns.some((y) => y.id === c.ref!.column));
      if (!src) continue;
      const targetName = fallback.doc.tables.find((x) => x.id === c.ref!.table)?.name ?? '';
      const targetId = nameToId.get(targetName.toLowerCase());
      const targetTable = doc.tables.find((x) => x.id === targetId);
      const targetCol = targetTable?.columns.find((y) => y.name.toLowerCase() === (src.columns.find((z) => z.id === c.ref!.column)?.name ?? '').toLowerCase());
      if (targetTable && targetCol) c.ref = { table: targetTable.id, column: targetCol.id };
      else delete c.ref;
    }
  }
  if (adopted) warnings.push('有语句没被 SQL 解析器识别，已用简易识别兜底（列更少，建议检查）');
  return adopted;
}

const INTERESTING = /^\s*(CREATE\s+(TABLE|UNIQUE\s+INDEX|INDEX)|ALTER\s+TABLE|COMMENT\s+ON)/i;

/**
 * 把**方言外扩展类型**写成双引号形式，让解析器能过。
 *
 * pgvector 的 `vector(1536)`、`halfvec(2000)`、PostGIS 的部分写法都不在 node-sql-parser
 * 的类型表里，直接解析会报语法错——而 RAG 的表里 vector 列恰恰是核心列，不能整张表丢掉。
 * PostgreSQL 允许 `"vector(1536)"` 这种带引号的类型名（解析器把它当字符串原样给出），
 * 所以只在解析前把这类「已知扩展类型」包上引号；`typeText` 再把引号去掉。
 *
 * 只改写**列定义位置**（行首的 `名字 类型(...)` 或 `, 名字 类型(...)`），不碰表达式。
 */
const EXTENSION_TYPES = [
  'vector', 'halfvec', 'sparsevec', 'bit', 'varbit', 'geometry', 'geography',
  'tsvector', 'tsquery', 'int4range', 'int8range', 'numrange', 'daterange', 'ltree', 'citext',
];

function quoteExtensionTypes(statement: string): string {
  if (!EXTENSION_TYPES.some((t) => new RegExp(`\\b${t}\\s*\\(`, 'i').test(statement))) return statement;
  const names = EXTENSION_TYPES.join('|');
  // 已经带引号的跳过；只处理「行首 / 逗号 / 括号后」的列定义位置。
  return statement.replace(
    new RegExp(`(^|[(,]\\s*)(["\`\\w]+\\s+)(${names})(\\s*\\([^()]*\\))`, 'gi'),
    (_m, lead: string, name: string, type: string, args: string) => `${lead}${name}"${type}${args.replace(/\s+/g, '')}"`,
  );
}

/**
 * 识别一份 SQL（建表 + 改表 + 注释 + 唯一索引），返回画布值。
 *
 * `dialect` 同时决定用哪个方言的解析器与生成的 doc 方言。空输入 / 全是噪声语句
 * 时返回空文档（`tables: []`），不抛。
 *
 * **方言容错**：真实脚本经常混着来（MySQL dump 里带 `COMMENT ON`、PG dump 里带反引号）。
 * 主方言解析失败时先用**另一个方言**再试一次（成功就记一句提示），最后才退回正则兜底——
 * 「用户贴了什么就该尽量认出来」比「严格按声明的方言报错」有用。
 */
export function parseSqlDesign(raw: string, dialect: DbDesignDialect = 'postgresql'): SqlDesignResult {
  const text = String(raw ?? '');
  const warnings: string[] = [];
  const doc: DbDesignDoc = { v: 1, schema: DBDESIGN_SCHEMA, dialect, tables: [], notes: [], aiNotes: [] };
  const stats = {
    tables: 0, columns: 0, foreignKeys: 0, comments: 0, uniqueIndexes: 0,
    alters: 0, regexFallback: 0, crossDialect: 0, ignored: 0,
  };
  const pending: {
    refs: PendingRef[]; pkCols: Map<string, Set<string>>; uniques: Map<string, string[][]>;
  } = { refs: [], pkCols: new Map(), uniques: new Map() };
  const comments: PendingComment[] = [];
  const alterStatements: Ast[] = [];
  const indexStatements: Ast[] = [];
  const parser = parserFor(dialect);
  const otherDialect: DbDesignDialect = dialect === 'mysql' ? 'postgresql' : 'mysql';
  const otherParser = parserFor(otherDialect);

  for (const rawStatement of splitStatements(text, dialect)) {
    if (!INTERESTING.test(rawStatement)) { stats.ignored += 1; continue; }
    // 扩展类型（pgvector 的 vector(1536) 等）先包上引号，否则解析器直接语法错、整张表丢掉。
    const statement = quoteExtensionTypes(rawStatement);
    // 先按声明的方言解析；失败再用另一方言试一次（脚本里混写方言很常见）。
    let ast: Ast | Ast[] | null = null;
    let primaryError: unknown = null;
    try {
      ast = parser.astify(statement, { database: dialect }) as Ast | Ast[];
    } catch (e) {
      primaryError = e;
    }
    if (ast === null) {
      try {
        ast = otherParser.astify(statement, { database: otherDialect }) as Ast | Ast[];
        stats.crossDialect += 1;
      } catch { ast = null; }
    }
    if (ast === null) {
      if (/^\s*CREATE\s+TABLE/i.test(statement)) {
        // 兜底走**原文**：正则版自己认识 vector(1536) 这类类型文本。
        const adopted = adoptRegexTables(doc, rawStatement, dialect, warnings);
        if (adopted) { stats.regexFallback += 1; stats.tables += adopted; continue; }
      }
      const reason = primaryError instanceof Error ? primaryError.message.slice(0, 80) : '无法识别';
      warnings.push(`跳过无法解析的语句：${statement.replace(/\s+/g, ' ').slice(0, 80)}（${reason}）`);
      continue;
    }
    for (const st of Array.isArray(ast) ? ast : [ast]) {
      if (!st || typeof st !== 'object') continue;
      if (st.type === 'create' && st.keyword === 'table') {
        const table = buildTable(st, doc.tables.length, warnings, pending);
        if (table) { doc.tables.push(table); stats.tables += 1; }
      } else if (st.type === 'alter' && (st.keyword === 'table' || Array.isArray(st.table))) {
        // MySQL 的 ALTER AST 不带 keyword，只给 table 数组。
        alterStatements.push(st);
        stats.alters += 1;
      } else if (st.type === 'create' && st.keyword === 'index') {
        indexStatements.push(st);
        stats.uniqueIndexes += 1;
      } else if (st.type === 'comment' && st.keyword === 'on') {
        const text = renderValue(st.expr?.expr).replace(/^'|'$/g, '');
        const target = st.target ?? {};
        if (text && target.type === 'table') {
          comments.push({ table: tableName(target.name), text });
        } else if (text && target.type === 'column') {
          comments.push({
            table: tableName(target.name),
            column: columnName(target.name),
            text,
          });
        }
      }
    }
  }

  // 第二遍：ALTER TABLE（ADD COLUMN / ADD CONSTRAINT）+ CREATE INDEX。
  // 放在所有 CREATE TABLE 之后，是因为 dump 里外键常常写成尾部的一串 ALTER。
  for (const st of alterStatements) {
    const name = tableName(st.table);
    const table = doc.tables.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!table) { warnings.push(`ALTER TABLE「${name}」指向的表不在已识别的表里`); continue; }
    const exprs = Array.isArray(st.expr) ? st.expr as Ast[] : [];
    for (const expr of exprs) {
      if (String(expr.action ?? '').toLowerCase() !== 'add') continue;
      if (expr.resource === 'column' || expr.column) {
        const colName = columnName(expr.column);
        if (!colName || table.columns.some((c) => c.name === colName)) continue;
        const column: DbDesignColumn = {
          id: `${table.id}.c${table.columns.length + 1}`,
          name: colName,
          type: typeText(expr.definition),
        };
        if (expr.nullable && String(expr.nullable.type ?? '').includes('not null')) column.nullable = false;
        const defVal = renderValue(expr.default_val?.value ?? expr.default_val);
        if (defVal && defVal.toUpperCase() !== 'NULL') column.default = defVal;
        table.columns.push(column);
        continue;
      }
      const constraint = expr.create_definitions ?? expr;
      const kind = String(constraint.constraint_type ?? '').toLowerCase();
      const cols = (Array.isArray(constraint.definition) ? constraint.definition : []).map(columnName).filter(Boolean);
      if (kind === 'primary key') {
        pending.pkCols.set(table.id, new Set([...(pending.pkCols.get(table.id) ?? []), ...cols]));
      } else if (kind === 'unique' || kind === 'unique key') {
        pending.uniques.set(table.id, [...(pending.uniques.get(table.id) ?? []), cols]);
      } else if (kind.includes('foreign key')) {
        const refDef = constraint.reference_definition;
        const targetCols = (Array.isArray(refDef?.definition) ? refDef.definition : []).map(columnName).filter(Boolean);
        const source = table.columns.find((c) => c.name === cols[0]);
        if (!source || !refDef) continue;
        pending.refs.push({
          tableId: table.id,
          columnId: source.id,
          columnName: source.name,
          targetTable: tableName(refDef.table),
          targetColumn: targetCols[0] ?? '',
          ...refActions(refDef),
        });
      }
    }
  }

  // CREATE UNIQUE INDEX：单列 → 该列标唯一；多列 / 非唯一索引 → 值里没有对应模型，报一句。
  for (const st of indexStatements) {
    const name = tableName(st.table);
    const table = doc.tables.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!table) { warnings.push(`CREATE INDEX 指向的表「${name}」不在已识别的表里`); continue; }
    const cols = (Array.isArray(st.index_columns) ? st.index_columns : [])
      .map((c: Ast) => columnName(c)).filter(Boolean);
    const unique = String(st.index_type ?? '').toLowerCase() === 'unique';
    if (unique && cols.length === 1) {
      const column = table.columns.find((c) => c.name === cols[0]);
      if (column) { column.unique = true; continue; }
    }
    warnings.push(`${table.name}：${unique ? '唯一' : ''}索引 ${st.index ?? ''}(${cols.join(', ')}) 未建模（画布只保留单列唯一）`);
  }

  // 主键 / 唯一约束落到列上（多列主键：每列都标 pk——值里没有「复合主键」这个形状，
  // 导出时由 exportDdl 合并成一条表级 PRIMARY KEY，见 shared/fields/dbdesign/index.ts）。
  for (const [tableId, cols] of pending.pkCols) {
    const table = doc.tables.find((t) => t.id === tableId);
    if (!table) continue;
    for (const c of table.columns) if (cols.has(c.name)) c.pk = true;
  }
  // 单列唯一落到列的 unique；多列唯一进 table.uniqueKeys（任务 #138：`UNIQUE (doc_id, chunk_id)` 这种
  // 联合唯一在关联表 / RAG 切片表上很常见，上一版只能写进评论让人手工补 DDL）。
  for (const [tableId, groups] of pending.uniques) {
    const table = doc.tables.find((t) => t.id === tableId);
    if (!table) continue;
    for (const cols of groups) {
      if (cols.length === 1) {
        for (const c of table.columns) if (c.name === cols[0]) c.unique = true;
        continue;
      }
      if (cols.length < 2) continue;
      const exists = (table.uniqueKeys ?? []).some((k) => k.length === cols.length && k.every((n, i) => n === cols[i]));
      if (exists) continue;
      table.uniqueKeys = [...(table.uniqueKeys ?? []), cols];
    }
  }

  stats.foreignKeys = applyRefs(doc, pending.refs, warnings);

  // 注释最后落：COMMENT ON 可能出现在 CREATE TABLE 之前（pg_dump 的习惯）。
  for (const c of comments) {
    const table = doc.tables.find((t) => t.name.toLowerCase() === c.table.toLowerCase());
    if (!table) continue;
    if (!c.column) { table.comment = c.text; stats.comments += 1; continue; }
    const column = table.columns.find((x) => x.name === c.column);
    if (!column) continue;
    column.comment = c.text;
    stats.comments += 1;
  }

  stats.columns = doc.tables.reduce((n, t) => n + t.columns.length, 0);
  doc.title = doc.tables.length ? `${doc.tables.length} 张表（SQL 导入）` : 'SQL 导入';
  return { doc, warnings, stats };
}
