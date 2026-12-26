// 侧栏拖拽排序的落点判定（纯函数，任务 #175 从 index.tsx 拆出）。
//
// 口径（对照视频「⑥ 菜单拖拽排序」）：
//   - 指针 Y → 落点行 + 三区（上 30% before / 中间 inside / 下 30% after）。
//   - 行的 top/height 用拖拽开始时的**布局几何**（缓存值），不随「让位」位移变化——
//     否则让位把行挪开后落点会来回跳（指针在缝隙里反复命中不同行）。
//   - makeWayFrom：落点在 index（before / after）时，从哪一行起整体向下让出空隙；
//     inside 表示收成子条目，不让位（只高亮目标行）。

export type DropZone = 'before' | 'inside' | 'after';

export interface DropRow {
  top: number;
  height: number;
}

export interface DropTarget {
  index: number;
  zone: DropZone;
}

/** 在按视觉顺序排好的行几何里，找到指针 Y 对应的落点；没有行返回 null。 */
export function resolveDrop<T extends DropRow>(rows: T[], y: number): DropTarget | null {
  if (!rows.length) return null;
  let index = rows.findIndex((r) => y < r.top + r.height);
  if (index < 0) index = rows.length - 1;
  const r = rows[index];
  const ratio = (y - r.top) / (r.height || 1);
  const zone: DropZone = ratio < 0.3 ? 'before' : ratio > 0.7 ? 'after' : 'inside';
  return { index, zone };
}

/** 让位的起点行下标：before → 目标行起；after → 目标行下一行起；inside → -1（不让位）。 */
export function makeWayFrom(index: number, zone: DropZone): number {
  if (zone === 'inside') return -1;
  return zone === 'before' ? index : index + 1;
}
