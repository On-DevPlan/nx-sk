// 列表排序的**唯一算法**：把 from 处的元素搬到 insertAt（**插入位**，不是下标）。
//
// 为什么在 shared：版式重排（服务端 / 面板）与前端列表排序用的是同一条语义，
// 两份实现必然漂移成「面板上好好的，CLI 读出另一套」。
//
// 插入位语义（与浏览器的拖拽直觉一致）：
//   insertAt = 0  → 插到最前
//   insertAt = n  → 插到最后
//   insertAt === from 或 from + 1 → 原地不动（返回**同一个**数组，不制造一次无意义的写）
export function reorderAt<T>(list: T[], from: number, insertAt: number): T[];
export function reorderAt(list: null | undefined, from: number, insertAt: number): null | undefined;
export function reorderAt<T>(list: T[] | null | undefined, from: number, insertAt: number): T[] | null | undefined {
  if (!Array.isArray(list)) return list;
  if (!Number.isInteger(from) || from < 0 || from >= list.length) return list;
  if (insertAt === from || insertAt === from + 1) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(insertAt > from ? insertAt - 1 : insertAt, 0, item);
  return next;
}
