// 值的「空 / 非空」判据 —— 服务端侧。
//
// `isBlank` 已下沉到 `shared/values.ts`（面板的大纲 / 筛选也要用同一条判据，
// 两份实现必然漂移成「大纲说已填、完整度说没填」）。这里保留 re-export，
// 服务端老导入点（core/render、core/fields/entrylist）不受影响。
//
// `isStoredEmpty` 只有服务端用（决定值要不要输出），留在这一层。

export { isBlank } from '../shared/values.ts';

/**
 * 「这个字段真的没有东西可带出去」—— 与 isBlank 的区别只在表格：
 *
 *   - `isBlank` 决定**完整度**：有列没行的表算「没填」（不然一张空表就把进度撑满了）。
 *   - `isStoredEmpty` 决定**值要不要输出**：还有列就说明结构在，要带出去 ——
 *     否则面板拿不到列，用户搭好的骨架（列 + 默认值）一保存就"消失"了。
 */
export function isStoredEmpty(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') {
    // 引用文档（reference）：refs 空**且没有 warnings** 才是真没东西可带。
    // 带 warnings 的空引用文档要留档（#21：结构引用在写入点被拒，
    // 「为什么我的引用没了」的台账不能跟着值一起被清空）。
    const refs = (v as { refs?: unknown }).refs;
    if (Array.isArray(refs)) {
      const warns = (v as { warnings?: unknown[] }).warnings;
      return !refs.length && !(Array.isArray(warns) && warns.length);
    }
    const rows = (v as { rows?: unknown }).rows;
    if (Array.isArray(rows)) {
      const cols = (v as { columns?: unknown }).columns;
      return !rows.length && !(Array.isArray(cols) && cols.length);
    }
  }
  return String(v).trim() === '';
}

export function isPlainRow(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
