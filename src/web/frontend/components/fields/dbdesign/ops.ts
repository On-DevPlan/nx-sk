// dbdesign 画布的**纯操作**：加表 / 加列 / 改属性 / 删 / 移动 / 评论。
//
// 全部是「旧 doc → 新 doc」的纯函数，不碰 React、不碰 HTTP：
//   · 画布交互（拖表、改列名）与 AI 的 `dbdesign set` 走同一份数据形状；
//   · 每个操作都返回新对象（不改入参），这样 React 的脏值比较与撤销都靠得住。
// 位置用画布坐标（左上角），网格吸附在拖动结束时做（见 snapPos），不在每次移动时做。
import {
  DBDESIGN_SCHEMA, defaultTablePos,
} from '../../../../../shared/fields/dbdesign/index.ts';
import { COL_ROW_H, TABLE_FOOT_H, TABLE_HEAD_H, TABLE_W, tableHeight } from '../../../../../shared/fields/dbdesign/layout.ts';
import type {
  DbDesignColumn, DbDesignDoc, DbDesignNote, DbDesignNoteKind, DbDesignTable,
} from '../../../../../shared/fields/types.ts';

// 版式常量与自动布局住在 shared（服务端的 `dbdesign import` 也要摆位置），
// 这里只**转出**：画布、连线锚点、命中区域都从同一个来源读，避免两份数字漂移。
export { COL_ROW_H, TABLE_FOOT_H, TABLE_HEAD_H, TABLE_W, tableHeight };

/** 网格吸附（20px）：拖完别让表停在 137.4 这种坐标上。 */
export function snapPos(x: number, y: number): { x: number; y: number } {
  const g = 20;
  return { x: Math.max(0, Math.round(x / g) * g), y: Math.max(0, Math.round(y / g) * g) };
}

function clone(doc: DbDesignDoc): DbDesignDoc {
  return {
    ...doc,
    tables: doc.tables.map((t) => ({ ...t, columns: t.columns.map((c) => ({ ...c, ...(c.ref ? { ref: { ...c.ref } } : {}) })) })),
    notes: doc.notes.map((n) => ({ ...n })),
    aiNotes: doc.aiNotes.map((n) => ({ ...n })),
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

/** 新表 / 新列的 id：在文档内唯一，改名字不会换 id（外键与评论都挂在 id 上）。 */
function newTableId(doc: DbDesignDoc): string {
  let n = doc.tables.length + 1;
  const taken = new Set(doc.tables.map((t) => t.id));
  while (taken.has(`t${n}`)) n += 1;
  return `t${n}`;
}

function newColumnId(table: DbDesignTable): string {
  let n = table.columns.length + 1;
  const taken = new Set(table.columns.map((c) => c.id));
  while (taken.has(`${table.id}.c${n}`)) n += 1;
  return `${table.id}.c${n}`;
}

/** 新表名：`table_1` 起步，撞名就加序号（DDL 里表名不能重复）。 */
function newTableName(doc: DbDesignDoc): string {
  const taken = new Set(doc.tables.map((t) => t.name.toLowerCase()));
  let n = doc.tables.length + 1;
  while (taken.has(`table_${n}`)) n += 1;
  return `table_${n}`;
}

export function addTable(doc: DbDesignDoc): { doc: DbDesignDoc; table: DbDesignTable } {
  const next = clone(doc);
  const id = newTableId(next);
  const pos = defaultTablePos(next.tables.length);
  const table: DbDesignTable = {
    id,
    name: newTableName(next),
    x: pos.x,
    y: pos.y,
    columns: [
      { id: `${id}.c1`, name: 'id', type: next.dialect === 'mysql' ? 'bigint' : 'bigserial', pk: true },
    ],
  };
  next.tables.push(table);
  next.updatedAt = nowIso();
  return { doc: next, table };
}

export function removeTable(doc: DbDesignDoc, tableId: string): DbDesignDoc {
  const next = clone(doc);
  next.tables = next.tables.filter((t) => t.id !== tableId);
  // 引用被删表的列：外键一并摘掉（否则设计里会留下一堆指向不存在表的引用）。
  for (const t of next.tables) {
    for (const c of t.columns) if (c.ref?.table === tableId) delete c.ref;
  }
  // 挂在这张表（及它列上）的评论一并删——评论指向的对象没了，留着只会误导 AI。
  // 用户评论与 AI 评论是两个字段，都要清（任务 #143）。
  next.notes = next.notes.filter((n) => n.tableId !== tableId);
  next.aiNotes = next.aiNotes.filter((n) => n.tableId !== tableId);
  next.updatedAt = nowIso();
  return next;
}

export function moveTable(doc: DbDesignDoc, tableId: string, x: number, y: number): DbDesignDoc {
  const next = clone(doc);
  const table = next.tables.find((t) => t.id === tableId);
  if (!table) return doc;
  const pos = snapPos(x, y);
  table.x = pos.x;
  table.y = pos.y;
  next.updatedAt = nowIso();
  return next;
}

export function patchTable(doc: DbDesignDoc, tableId: string, patch: Partial<Pick<DbDesignTable, 'name' | 'comment' | 'color' | 'uniqueKeys'>>): DbDesignDoc {
  const next = clone(doc);
  const table = next.tables.find((t) => t.id === tableId);
  if (!table) return doc;
  if (patch.name !== undefined) table.name = String(patch.name).trim() || table.name;
  if (patch.comment !== undefined) { if (patch.comment) table.comment = patch.comment; else delete table.comment; }
  if (patch.color !== undefined) { if (patch.color) table.color = patch.color; else delete table.color; }
  if (patch.uniqueKeys !== undefined) {
    // 只留 2 列以上的组，按列顺序规整、去掉重复组（同一组换个勾选顺序不该变成两条）。
    const order = new Map(table.columns.map((c, i) => [c.name, i]));
    const seen = new Set<string>();
    const keys: string[][] = [];
    for (const cols of patch.uniqueKeys) {
      const norm = [...new Set(cols)].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
      if (norm.length < 2) continue;
      const sig = norm.join('\u0000');
      if (seen.has(sig)) continue;
      seen.add(sig);
      keys.push(norm);
    }
    if (keys.length) table.uniqueKeys = keys; else delete table.uniqueKeys;
  }
  next.updatedAt = nowIso();
  return next;
}

export function addColumn(doc: DbDesignDoc, tableId: string): { doc: DbDesignDoc; column: DbDesignColumn } | null {
  const next = clone(doc);
  const table = next.tables.find((t) => t.id === tableId);
  if (!table) return null;
  const id = newColumnId(table);
  const column: DbDesignColumn = { id, name: `column_${table.columns.length + 1}`, type: 'text' };
  table.columns.push(column);
  next.updatedAt = nowIso();
  return { doc: next, column };
}

export function removeColumn(doc: DbDesignDoc, columnId: string): DbDesignDoc {
  const next = clone(doc);
  for (const t of next.tables) {
    const at = t.columns.findIndex((c) => c.id === columnId);
    if (at >= 0) { t.columns.splice(at, 1); break; }
  }
  // 指向这一列的外键一并摘掉。
  for (const t of next.tables) {
    for (const c of t.columns) if (c.ref?.column === columnId) delete c.ref;
  }
  next.notes = next.notes.filter((n) => n.columnId !== columnId);
  next.aiNotes = next.aiNotes.filter((n) => n.columnId !== columnId);
  next.updatedAt = nowIso();
  return next;
}

/** 改一列：名称 / 类型 / 主键 / 非空 / 唯一 / 默认值 / 注释 / 外键。 */
export function patchColumn(doc: DbDesignDoc, columnId: string, patch: Partial<DbDesignColumn>): DbDesignDoc {
  const next = clone(doc);
  for (const t of next.tables) {
    const c = t.columns.find((x) => x.id === columnId);
    if (!c) continue;
    if (patch.name !== undefined) c.name = String(patch.name).trim() || c.name;
    if (patch.type !== undefined) c.type = String(patch.type).trim() || c.type;
    if (patch.pk !== undefined) { if (patch.pk) c.pk = true; else delete c.pk; }
    if (patch.nullable !== undefined) { if (patch.nullable === false) c.nullable = false; else delete c.nullable; }
    if (patch.unique !== undefined) { if (patch.unique) c.unique = true; else delete c.unique; }
    if (patch.default !== undefined) { if (patch.default) c.default = patch.default; else delete c.default; }
    if (patch.comment !== undefined) { if (patch.comment) c.comment = patch.comment; else delete c.comment; }
    if (patch.ref !== undefined) {
      // 级联动作（onDelete / onUpdate）跟着 ref 一起走：检查器只改动作时也要原样保留。
      if (patch.ref && patch.ref.table && patch.ref.column) {
        c.ref = {
          table: patch.ref.table,
          column: patch.ref.column,
          ...(patch.ref.onDelete ? { onDelete: String(patch.ref.onDelete).toUpperCase() } : {}),
          ...(patch.ref.onUpdate ? { onUpdate: String(patch.ref.onUpdate).toUpperCase() } : {}),
        };
      } else delete c.ref;
    }
    break;
  }
  next.updatedAt = nowIso();
  return next;
}

/** 把 source 列指向 target 列（外键）；两列同属一张表时不允许（自引用要另开一条列）。 */
export function linkColumns(doc: DbDesignDoc, sourceColumnId: string, targetColumnId: string): DbDesignDoc {
  if (sourceColumnId === targetColumnId) return doc;
  const next = clone(doc);
  let target: { tableId: string; columnId: string } | null = null;
  for (const t of next.tables) {
    const c = t.columns.find((x) => x.id === targetColumnId);
    if (c) { target = { tableId: t.id, columnId: c.id }; break; }
  }
  if (!target) return doc;
  for (const t of next.tables) {
    const c = t.columns.find((x) => x.id === sourceColumnId);
    if (!c) continue;
    if (t.id === target.tableId) return doc;
    c.ref = { table: target.tableId, column: target.columnId };
    break;
  }
  next.updatedAt = nowIso();
  return next;
}

/**
 * 列表换序（任务 #144）：表格列表 / 列列表的拖拽手柄都落到这两个纯函数。
 * 换的是数组顺序（DDL 导出顺序、画布层叠顺序都跟着变），不改 id / 外键 / 评论。
 * 越界的下标原样返回，不制造空位。
 */
export function reorderTables(doc: DbDesignDoc, from: number, to: number): DbDesignDoc {
  if (from === to || from < 0 || to < 0 || from >= doc.tables.length || to >= doc.tables.length) return doc;
  const next = clone(doc);
  const [item] = next.tables.splice(from, 1);
  next.tables.splice(to, 0, item);
  next.updatedAt = nowIso();
  return next;
}

export function reorderColumns(doc: DbDesignDoc, tableId: string, from: number, to: number): DbDesignDoc {
  if (from === to || from < 0 || to < 0) return doc;
  const next = clone(doc);
  const table = next.tables.find((t) => t.id === tableId);
  if (!table || from >= table.columns.length || to >= table.columns.length) return doc;
  const [item] = table.columns.splice(from, 1);
  table.columns.splice(to, 0, item);
  next.updatedAt = nowIso();
  return next;
}

/**
 * 追加一条评论。默认写用户评论（notes）；`kind: 'ai'` 写 AI 评论（aiNotes）——
 * 两个独立 JSON 字段（任务 #143），id 前缀也分开（`n…` / `a…`）。
 */
export function addNote(
  doc: DbDesignDoc,
  text: string,
  tableId?: string | null,
  columnId?: string | null,
  kind: DbDesignNoteKind = 'user',
): DbDesignDoc {
  const body = String(text).trim();
  if (!body) return doc;
  const next = clone(doc);
  const note: DbDesignNote = {
    id: `${kind === 'ai' ? 'a' : 'n'}${Date.now().toString(36)}`,
    text: body.slice(0, 4000),
    ...(tableId ? { tableId } : {}),
    ...(columnId ? { columnId } : {}),
    at: nowIso(),
  };
  if (kind === 'ai') next.aiNotes.push(note); else next.notes.push(note);
  next.updatedAt = note.at;
  return next;
}

/**
 * 评论列表换序（任务 #147）：拖拽手柄落到这个纯函数。
 * 只换 `notes` / `aiNotes` 里对应那一个数组的顺序，两类不混排；越界原样返回。
 */
export function reorderNotes(doc: DbDesignDoc, kind: DbDesignNoteKind, from: number, to: number): DbDesignDoc {
  const source = kind === 'ai' ? doc.aiNotes : doc.notes;
  if (from === to || from < 0 || to < 0 || from >= source.length || to >= source.length) return doc;
  const next = clone(doc);
  const list = kind === 'ai' ? next.aiNotes : next.notes;
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
  next.updatedAt = nowIso();
  return next;
}

export function removeNote(doc: DbDesignDoc, noteId: string): DbDesignDoc {
  const next = clone(doc);
  // 两类评论 id 前缀不同、不会相撞；按 id 两边都摘一遍最稳。
  next.notes = next.notes.filter((n) => n.id !== noteId);
  next.aiNotes = next.aiNotes.filter((n) => n.id !== noteId);
  next.updatedAt = nowIso();
  return next;
}

export function setDialect(doc: DbDesignDoc, dialect: DbDesignDoc['dialect']): DbDesignDoc {
  const next = clone(doc);
  next.dialect = dialect;
  next.updatedAt = nowIso();
  return next;
}

export function setTitle(doc: DbDesignDoc, title: string): DbDesignDoc {
  const next = clone(doc);
  const t = String(title).trim();
  if (t) next.title = t; else delete next.title;
  return next;
}

/** 空文档（新字段）：一张 `new_table`，打开就有东西可加。 */
export function seedDoc(dialect: DbDesignDoc['dialect'] = 'postgresql'): DbDesignDoc {
  const id = 't1';
  return {
    v: 1,
    schema: DBDESIGN_SCHEMA,
    dialect,
    tables: [{
      id,
      name: 'new_table',
      x: 40,
      y: 40,
      columns: [
        { id: `${id}.c1`, name: 'id', type: dialect === 'mysql' ? 'bigint' : 'bigserial', pk: true },
        { id: `${id}.c2`, name: 'created_at', type: 'timestamp', nullable: false, default: dialect === 'mysql' ? 'CURRENT_TIMESTAMP' : 'now()' },
      ],
    }],
    notes: [],
    aiNotes: [],
  };
}
