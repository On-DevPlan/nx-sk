// 值的「空 / 非空」判据 —— **唯一实现**（零依赖，前后端共用）。
//
// 为什么住在 shared：完整度（后端 core/render）、写入归一（字段行为）与面板的
// 大纲 / 筛选都要用同一条判据。如果面板自己再写一份 `undefined/null/''/[]`，
// 就会和服务端算出两种「填没填」——大纲显示已填、完整度却把它算进 missing。
//
// `core/values.ts` 从这里 re-export，服务端老导入点不受影响；
// 本文件必须保持零依赖（浏览器要打包它）。

export function isBlank(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  // 表格文档：一行都没有就算没填（有列没数据不算填了内容）。
  // 密文对象没有 rows，不受这条影响。
  if (typeof v === 'object' && !isRefDoc(v)) {
    const rows = (v as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows.length === 0;
  }
  // 引用文档（reference）：一个引用都没有 = 没填（与空表同一判据）。
  if (isRefDoc(v)) return (v as { refs: unknown[] }).refs.length === 0;
  return String(v).trim() === '';
}

/** 文档型引用值（reference 字段）的形状判据：{ v, refs: [] }。 */
function isRefDoc(v: unknown): v is { refs: unknown[] } {
  return !!v && typeof v === 'object' && Array.isArray((v as { refs?: unknown }).refs);
}
