// dbdesign 的**追加式导入**（任务 #158）：导入 SQL / 示例时把新表接到现有设计后面，
// 而不是整份覆盖——用户点一下工具栏不该把自己画了半天的表弄丢。
//
// 纯函数：不改入参，返回合并后的新 doc。规则：
//   · 现有表 / 列 / 评论一条不删；新表的 id 重新编号避开现有 id；
//   · 表名撞名加 `_2` / `_3` 后缀（DDL 里表名不能重复）；
//   · 新表内部的 `ref` 跟着 id 重映射；指向外部（来稿里没有的表）的外键摘掉；
//   · 新表的坐标平移到现有内容的右侧，不和旧表叠在一起；
//   · 评论的 tableId / columnId 跟着重映射，id 撞了也重新生成。
//   · 现有 doc 为空时直接返回 incoming（没有可覆盖的东西）。
import type { DbDesignColumn, DbDesignDoc, DbDesignNote, DbDesignTable } from '../types.ts';
import { TABLE_W } from './layout.ts';

function hasTables(doc: DbDesignDoc): boolean {
  return doc.tables.length > 0;
}

function nextTableIdFactory(doc: DbDesignDoc): () => string {
  const taken = new Set(doc.tables.map((t) => t.id));
  let n = 0;
  for (const id of taken) {
    const m = /^t(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return () => {
    let id: string;
    do { n += 1; id = `t${n}`; } while (taken.has(id));
    taken.add(id);
    return id;
  };
}

function uniqueTableName(name: string, taken: Set<string>): string {
  const lower = name.toLowerCase();
  if (!taken.has(lower)) { taken.add(lower); return name; }
  let n = 2;
  while (taken.has(`${lower}_${n}`)) n += 1;
  const out = `${name}_${n}`;
  taken.add(out.toLowerCase());
  return out;
}

function uniqueNoteId(id: string, prefix: 'n' | 'a', taken: Set<string>, seq: { n: number }): string {
  let candidate = id || `${prefix}${seq.n}`;
  while (taken.has(candidate)) { seq.n += 1; candidate = `${prefix}${seq.n}`; }
  taken.add(candidate);
  return candidate;
}

function cloneColumn(c: DbDesignColumn, id: string): DbDesignColumn {
  return { ...c, id, ...(c.ref ? { ref: { ...c.ref } } : {}) };
}

/**
 * 把 incoming 追加到 base 后面（不覆盖 base 的任何表 / 列 / 评论）。
 * incoming 为空或 base 为空时返回一份独立的副本，调用方可以安心 emit。
 */
export function appendDbDesign(base: DbDesignDoc, incoming: DbDesignDoc): DbDesignDoc {
  if (!hasTables(incoming) && incoming.notes.length === 0 && incoming.aiNotes.length === 0) {
    return base;
  }
  if (!hasTables(base) && base.notes.length === 0 && base.aiNotes.length === 0) {
    return {
      ...incoming,
      tables: incoming.tables.map((t) => ({ ...t, columns: t.columns.map((c) => cloneColumn(c, c.id)) })),
      notes: incoming.notes.map((n) => ({ ...n })),
      aiNotes: incoming.aiNotes.map((n) => ({ ...n })),
    };
  }

  const nextId = nextTableIdFactory(base);
  const takenNames = new Set(base.tables.map((t) => t.name.toLowerCase()));
  const tableIdMap = new Map<string, string>();
  const columnIdMap = new Map<string, string>();
  const newTables: DbDesignTable[] = [];

  // 位置：把 incoming 整体平移到现有内容右侧，minY 对齐现有最上方。
  const baseMaxX = Math.max(...base.tables.map((t) => t.x + TABLE_W));
  const baseMinY = Math.min(...base.tables.map((t) => t.y));
  const inMinX = Math.min(...incoming.tables.map((t) => t.x));
  const inMinY = Math.min(...incoming.tables.map((t) => t.y));
  const dx = baseMaxX + 80 - inMinX;
  const dy = baseMinY - inMinY;

  for (const t of incoming.tables) {
    const id = nextId();
    tableIdMap.set(t.id, id);
    const columns = t.columns.map((c, i) => {
      const colId = `${id}.c${i + 1}`;
      columnIdMap.set(c.id, colId);
      return cloneColumn(c, colId);
    });
    newTables.push({
      ...t,
      id,
      name: uniqueTableName(t.name, takenNames),
      x: t.x + dx,
      y: t.y + dy,
      columns,
    });
  }
  // 外键第二遍：只在 incoming 内部重映射；指向 base 旧表或未知目标的外键摘掉。
  for (const t of newTables) {
    for (const c of t.columns) {
      if (!c.ref) continue;
      const targetTable = tableIdMap.get(c.ref.table);
      const targetColumn = columnIdMap.get(c.ref.column);
      if (targetTable && targetColumn && targetColumn.startsWith(`${targetTable}.`)) {
        c.ref = { ...c.ref, table: targetTable, column: targetColumn };
      } else {
        delete c.ref;
      }
    }
  }

  const mapNotes = (list: DbDesignNote[], kind: 'user' | 'ai', taken: Set<string>): DbDesignNote[] => {
    const seq = { n: taken.size };
    const out: DbDesignNote[] = [];
    for (const n of list) {
      let tableId: string | undefined;
      let columnId: string | undefined;
      if (n.tableId) {
        tableId = tableIdMap.get(n.tableId);
        if (!tableId) continue; // 挂在不认识的表上：丢弃，别留悬空评论
      }
      if (n.columnId) {
        columnId = columnIdMap.get(n.columnId);
        if (!columnId) continue;
      }
      out.push({
        ...n,
        id: uniqueNoteId(n.id, kind === 'ai' ? 'a' : 'n', taken, seq),
        ...(tableId ? { tableId } : {}),
        ...(columnId ? { columnId } : {}),
      });
    }
    return out;
  };

  const notes = mapNotes(incoming.notes, 'user', new Set(base.notes.map((n) => n.id)));
  const aiNotes = mapNotes(incoming.aiNotes, 'ai', new Set(base.aiNotes.map((n) => n.id)));

  return {
    ...base,
    // 方言 / 标题归现有设计所有：导入不偷偷改用户已经定好的元信息。
    title: base.title || incoming.title,
    tables: [...base.tables.map((t) => ({ ...t, columns: t.columns.map((c) => cloneColumn(c, c.id)) })), ...newTables],
    notes: [...base.notes.map((n) => ({ ...n })), ...notes],
    aiNotes: [...base.aiNotes.map((n) => ({ ...n })), ...aiNotes],
  };
}
