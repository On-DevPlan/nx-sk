// dbdesign 的**版式**：表卡片尺寸 + 自动布局（任务 #137）。
//
// 为什么尺寸放在 shared 而不是画布组件里：布局要在**服务端**也能算（`dbdesign import`
// 把 SQL 识别成图时直接摆好位置，AI 打开就看到一张能读的 ERD），而画布的连线锚点
// 与命中区域也必须用同一组数字——两处各写一份，连线就会和列行错开。
//
// 自动布局用 dagre（drawDB 与 ChartDB 同款思路：按外键方向分层，从左到右排）。
// 它只读「表 id + 高度」和「ref 边」，产出的坐标写回 table.x / table.y——
// 和手动拖表落到同一份值里，所以「自动布局」不是另一种图，只是一次批量挪位置。
import dagre from '@dagrejs/dagre';
import type { DbDesignDoc, DbDesignTable } from '../types.ts';

/** 表卡片宽度（像素）。 */
export const TABLE_W = 260;
/** 表头高度。 */
export const TABLE_HEAD_H = 36;
/** 一行列的高度。 */
export const COL_ROW_H = 26;
/** 卡片底部留白（列区最后一行与圆角之间）。 */
export const TABLE_FOOT_H = 8;

export function tableHeight(table: DbDesignTable): number {
  return TABLE_HEAD_H + Math.max(1, table.columns.length) * COL_ROW_H + TABLE_FOOT_H;
}

export type LayoutDirection = 'LR' | 'TB';

export interface LayoutOptions {
  /** 分层方向：LR（默认，和外键箭头一致）或 TB。 */
  direction?: LayoutDirection;
  /** 同层节点间距。 */
  nodeGap?: number;
  /** 层间距。 */
  rankGap?: number;
}

/**
 * 按外键方向自动排布，返回**新的 doc**（不改入参）。
 *
 * 只给「表」建节点、只给「有效 ref」建边：悬空引用不会把布局带偏（问题清单里照样会报）。
 * 同一对表之间的多条外键只画一条边——布局只关心「谁依赖谁」，重复边只会把层距撑大。
 */
export function layoutDesign(doc: DbDesignDoc, options: LayoutOptions = {}): DbDesignDoc {
  if (doc.tables.length < 2) return doc;
  const direction = options.direction ?? 'LR';
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: direction,
    nodesep: options.nodeGap ?? 48,
    ranksep: options.rankGap ?? 96,
    marginx: 40,
    marginy: 40,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const byId = new Map(doc.tables.map((t) => [t.id, t]));
  for (const t of doc.tables) graph.setNode(t.id, { width: TABLE_W, height: tableHeight(t) });

  const seen = new Set<string>();
  for (const t of doc.tables) {
    for (const c of t.columns) {
      if (!c.ref || !byId.has(c.ref.table)) continue;
      if (c.ref.table === t.id) continue; // 自引用不参与分层
      const key = `${c.ref.table}->${t.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // 边的方向是「被引用表 → 引用表」：dagre 把 rank 0 放在最左/最上，
      // 于是父表（users）在左、子表（user_roles）在右，读起来和 ERD 的惯例一致。
      graph.setEdge(c.ref.table, t.id);
    }
  }

  dagre.layout(graph);

  return {
    ...doc,
    tables: doc.tables.map((t) => {
      const node = graph.node(t.id) as { x?: number; y?: number } | undefined;
      if (!node || typeof node.x !== 'number' || typeof node.y !== 'number') return t;
      // dagre 给的是节点中心；值里存的是左上角。
      return {
        ...t,
        x: Math.max(0, Math.round(node.x - TABLE_W / 2)),
        y: Math.max(0, Math.round(node.y - tableHeight(t) / 2)),
      };
    }),
  };
}
