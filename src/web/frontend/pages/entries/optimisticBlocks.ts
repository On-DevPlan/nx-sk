// 文档 / 卡片共用的「乐观加块」投影（任务 #217）。
//
// 加块走 POST /blocks 拿服务端确认；但 Enter 拆块 / + 添加块要**立刻**看见新块并聚焦
// （等一次往返再出块，快打时字还会落进旧块）。做法：
//   1. 面板先按系统哈希形态预分配 key（f_ + 16 位十六进制）并随请求带给服务端（field-key），
//      服务端认这种形态且不撞车时直接沿用 → 乐观块与落库块的 key 永远一致，不用事后换 key；
//   2. 新块先作为「待确认块」叠在**服务端确认过的条目**上渲染（本文件的 mergePendingAdds），
//      草稿里直接写这个 key 的值，用户打字照常进草稿；
//   3. 请求回来后以响应里的条目为准，再把还没回来的待确认块叠上去；失败则移除待确认块。
//
// 纯函数（不碰 React）→ 单测 tests/unit/optimistic-blocks.test.mjs 直接钉顺序与值。
import type { FieldDef } from '../../../../shared/fields/types.ts';
import type { BlockView } from '../../../../shared/structureTree.ts';
import type { EntryDetail } from './viewTypes.ts';

/** 一个还没被服务端确认的新块。`anchor` = 插在哪个块之后（null = 文档末尾）。 */
export interface PendingAdd {
  /** 属于哪条条目：切到别的条目时不能把它叠过去。 */
  entryId: string;
  key: string;
  /** 新块父级（沿用锚点的父级；末尾加块 = null）。 */
  parent: string | null;
  /** 锚点块 key；null = 追加到末尾。 */
  anchor: string | null;
  /** 发给服务端的 before 锚点（下一个兄弟；没有则 undefined = 接尾）。 */
  before?: string;
  /** 乐观行（sort/depth 在 merge 时按位置算，这里只当底稿）。 */
  row: BlockView;
  def: FieldDef;
  /** 初值（有才写进 values / 草稿）。 */
  value?: unknown;
  hasValue: boolean;
  /** 随本次加块一起改的既有字段值（拆块时当前块的左半句）。 */
  set?: Record<string, unknown>;
}

/** 面板预分配的字段 key：与服务端 hashFieldKey 同一形态（f_ + 16 位十六进制）。 */
export function genFieldKey(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return `f_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 把待确认块叠到一份结构上：每个待确认块插在锚点**子树之后**的扁平位置（文档拍平的阅读顺序；
 * 卡片里同父兄弟也按这个位置排），sort 取同父邻居之间的小数（不动已确认行的 sort，保持对象引用稳定）。
 */
export function mergeStructure(base: readonly BlockView[], pending: readonly PendingAdd[]): BlockView[] {
  if (!pending.length) return base as BlockView[];
  const rows: BlockView[] = base.map((r) => r);
  for (const p of pending) {
    const anchorRow = p.anchor ? rows.find((r) => r.key === p.anchor) : undefined;
    let idx = rows.length;
    if (anchorRow) {
      const anchorDepth = anchorRow.depth ?? 0;
      let j = rows.indexOf(anchorRow) + 1;
      while (j < rows.length && (rows[j].depth ?? 0) > anchorDepth) j += 1;
      idx = j;
    }
    const parent = p.parent ?? null;
    let prevSib: BlockView | null = null;
    let nextSib: BlockView | null = null;
    for (let i = idx - 1; i >= 0; i -= 1) {
      if ((rows[i].parent ?? null) === parent) { prevSib = rows[i]; break; }
    }
    for (let i = idx; i < rows.length; i += 1) {
      if ((rows[i].parent ?? null) === parent) { nextSib = rows[i]; break; }
    }
    const sort = prevSib && nextSib
      ? (prevSib.sort + nextSib.sort) / 2
      : prevSib ? prevSib.sort + 1
        : nextSib ? nextSib.sort - 1 : 0;
    const depth = parent === null ? 0 : ((rows.find((r) => r.key === parent)?.depth ?? 0) + 1);
    rows.splice(idx, 0, { ...p.row, parent, sort, depth });
  }
  return rows;
}

/** 把待确认块（含初值与随行 set）叠到服务端确认过的条目上。 */
export function mergePendingAdds(entry: EntryDetail, pending: readonly PendingAdd[]): EntryDetail {
  const own = pending.filter((p) => !p.entryId || p.entryId === entry.id);
  if (!own.length) return entry;
  const structure = mergeStructure(entry.structure || [], own);
  const known = new Set((entry.entryFields || []).map((f) => String(f.key)));
  const extra = own.map((p) => p.def).filter((d) => !known.has(String(d.key)));
  const values = { ...(entry.values || {}) };
  for (const p of own) {
    if (p.set) for (const [k, v] of Object.entries(p.set)) values[k] = v;
    if (p.hasValue) values[p.key] = p.value;
  }
  return {
    ...entry,
    structure,
    entryFields: [...(entry.entryFields || []), ...extra],
    fields: [...(entry.fields || []), ...extra],
    values,
  };
}
