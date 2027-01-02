// 纯渲染逻辑（不碰磁盘、不碰平台）——值格式化、条目序列化。
// 放 core 是为了能单测：这些函数决定了「读出去的形状」，是最该被钉住的契约。
//
// 这里**不解密**：解密需要密钥（异步、且属于安全边界），所以由调用方把一个
// `decrypt(blob) => 明文` 传进来（core/vault.js 的 `sensitiveViewer` 负责造它）。
// 这样 render 保持纯函数，而「什么时候允许看明文」仍然只有一个决策点。
import { FILL_LABELS, fillPolicy, isExcludedField } from './fields.ts';
// 值的「空/非空」判据与密文展示只有一个实现（P2 下沉，见 core/values.ts / core/sensitive.ts）；
// 这里 re-export，老的 `from './render.ts'` 导入点不受影响。
import { isBlank, isStoredEmpty } from './values.ts';
import { displaySensitive } from './sensitive.ts';
import { behaviorOf } from './fields/registry.ts';
import { grillBrief } from './fields/grill/index.ts';
import { SOURCE_FIELD, sourceFieldMeta } from './fields/source/builtin.ts';
import type { FieldDef } from '../shared/fields/types.ts';
import type { SerializedEntry } from '../shared/model.ts';
import type { EntryFieldView } from './store-shape.ts';
import { isDetachedField, isRetiredFieldRow } from './store-shape.ts';
import { isContainerDef } from '../shared/defTree.ts';
import { canvasLayoutOf } from '../shared/canvasLayout.ts';
import { normalizeNamespaceIds } from '../shared/model.ts';
export { isBlank, isStoredEmpty } from './values.ts';
export { displaySensitive } from './sensitive.ts';

/** 字段定义的读取侧形状：历史数据宽松，这里只列读取时真正会碰的键。 */
export interface ReadField {
  key: string;
  label: string;
  type: string;
  group?: string;
  hint?: string;
  options?: string[] | null;
  fields?: unknown;
  columns?: unknown;
  totals?: unknown;
  summary?: boolean;
  maxRows?: number | null;
  kind?: string;
  fill?: unknown;
  sensitive?: unknown;
  /** v15：读路径按结构行附加的出身标记（true=快速写入自动登记的扩展字段）；存储里不落。 */
  extension?: boolean;
}

/**
 * 条目的读取侧形状。归一化后 id/title/tags/values/时间戳全都在。
 */
export interface EntryLike {
  id: string;
  /** v11：版式与排序（entries.ext 列），画布布局随它下发。 */
  ext?: unknown;
  /** v14：呈现方式（card / doc / canvas）；缺省按 card。 */
  viewMode?: string;
  /** v21：所属命名空间成员列表（默认空间恒含；同一条条目可同时属于多个空间）。 */
  namespaceIds?: string[];
  title: string;
  /** v10：一句话说明；旧夹具/旧草稿可能没有。 */
  desc?: string;
  tags: string[];
  createdAt: string | null;
  updatedAt: string | null;
  values: Record<string, unknown>;
}

/** 值 → 人读字符串（bool / tags / 数组 / 标量 / entrylist 行 / 引用文档）。 */
export function formatValue(value: unknown): string {
  if (isBlank(value)) return '';
  // 对齐单：台账只报「确认状态 + 必答进度」，问题正文留给字段自己的面板。
  if (typeof value === 'object' && value && ('schema' in value || Array.isArray((value as { questions?: unknown }).questions))) {
    const brief = grillBrief(value);
    if (brief) return brief;
  }
  // 引用文档（reference）：计数 + locator 列表，**不展开被引用内容**（台账不刷屏）
  const refDoc = value as { refs?: unknown };
  if (typeof value === 'object' && Array.isArray(refDoc.refs)) {
    const refs = refDoc.refs as unknown[];
    return refs.length ? `引用 ${refs.length} 个：${refs.map(String).join('、')}` : '';
  }
  // 表格文档：按「列名=值 · 列名=值；下一行」压成一行。
  const doc = value as { rows?: unknown; columns?: unknown };
  if (typeof value === 'object' && Array.isArray(doc.rows)) {
    const cols = (Array.isArray(doc.columns) ? doc.columns : []) as Array<{ key: string; label?: string }>;
    const labelOf = (k: string) => cols.find((c) => c.key === k)?.label || k;
    return (doc.rows as Array<Record<string, unknown>>).map((row) => Object.entries(row || {})
      .filter(([, v]) => !isBlank(v))
      .map(([k, v]) => `${labelOf(k)}=${typeof v === 'boolean' ? (v ? '是' : '否') : (Array.isArray(v) ? v.join('、') : String(v))}`)
      .join(' · ')).filter(Boolean).join('；');
  }
  if (Array.isArray(value)) {
    if (value.length && value.every((x) => !!x && typeof x === 'object' && !Array.isArray(x))) {
      return value.map((row) => Object.entries(row as Record<string, unknown>)
        .filter(([, v]) => !isBlank(v))
        .map(([k, v]) => `${k}=${typeof v === 'boolean' ? (v ? '是' : '否') : String(v)}`)
        .join(' · ')).filter(Boolean).join('；');
    }
    return value.map(String).join('、');
  }
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

/** 条目序列化后的读取侧形状（面板 / CLI / dump 共用，声明在 shared）。 */
export type { SerializedEntry };

/**
 * 条目的**唯一序列化出口**（面板与 CLI 共用一份）。
 *
 * v15：`rows` 就是条目自己的结构行（没有模板可回退）。没有行时只给内置 source 的
 * 空结构——新条目/旧空条目都至少能看到「原始资料」这一块。
 */
export function serializeEntry(
  entry: EntryLike,
  { mask = false, decrypt, rows }: { mask?: boolean; decrypt?: (blob: unknown) => string; rows?: EntryFieldView[] | null } = {},
): SerializedEntry {
  // 任务 #20：脱离行（meta.detached）不进 defs——不序列化、不渲染、不计完整度；
  // 单独输出 detachedFields 清单给面板的恢复弹窗（restore 入口）。
  // 任务 #129：v11 退役的 ext 系统字段（「条目扩展」）读侧一律忽略——无论脱离与否，
  // 都不出现在字段定义或 detachedFields 里（历史遗留行不该在面板上常驻恢复入口）。
  const allRows = (rows && rows.length ? rows : [syntheticSourceRow()]).filter((r) => !isRetiredFieldRow(r));
  const liveRows = allRows.filter((r) => !isDetachedField(r));
  const detachedRows = allRows.filter((r) => isDetachedField(r));
  // v12：容器行没有值、也没有字段类型——它不是「一行字段」，读侧从这里起就摘掉。
  const valueRows = liveRows.filter((r) => r.kind !== 'container');
  const rawDefs: ReadField[] = valueRows.map((r) => ({
    ...(r.spec as unknown as ReadField),
    extension: r.meta?.origin === 'extension',
  }));
  // 归属（`group`）是读侧投影：就在每一行自己的 `parent` 上。
  const parentOfKey = new Map<string, string | undefined>();
  for (const r of liveRows) parentOfKey.set(r.key, r.parent ?? undefined);
  const defs: ReadField[] = rawDefs
    .filter((d) => !isContainerDef(d))
    .map((d) => ({ ...d, group: parentOfKey.get(String(d.key)) }) as ReadField);
  const c = completeness(entry, liveRows);
  const values: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = entry.values?.[def.key];
    // 这里用 isStoredEmpty 而不是 isBlank：空表（有列没行）要带出去，否则骨架丢失
    if (isStoredEmpty(raw)) { values[def.key] = null; continue; }
    if (def.type === 'entrylist' && Array.isArray(raw)) {
      values[def.key] = behaviorOf(def.type).reveal(def, raw, { mask, decrypt });
      continue;
    }
    if (def.type === 'table') {
      values[def.key] = behaviorOf(def.type).reveal(def, raw, { mask, decrypt });
      continue;
    }
    if (def.type === 'grill') {
      values[def.key] = behaviorOf(def.type).reveal(def, raw, { mask, decrypt });
      continue;
    }
    values[def.key] = behaviorOf(def.type).sensitive(def)
      ? displaySensitive(raw, { mask, decrypt })
      : raw;
  }
  return {
    id: entry.id,
    viewMode: entry.viewMode === 'doc' ? 'doc' : entry.viewMode === 'canvas' ? 'canvas' : 'card',
    canvas: canvasLayoutOf(entry.ext),
    title: entry.title,
    namespaceIds: normalizeNamespaceIds(entry.namespaceIds),
    desc: entry.desc || '',
    tags: entry.tags || [],
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    completeness: {
      filled: c.filled,
      total: c.total,
      ratio: c.ratio,
      excluded: c.excluded.length,
      excludedFilled: c.excludedFilled,
    },
    missing: c.missing.map((x) => ({ key: x.key, label: x.label })),
    excluded: c.excluded,
    values,
    // 条目自身的字段定义（含扩展字段；不含脱离行）。每项带 extension 出身标记。
    entryFields: defs as unknown as FieldDef[],
    detachedFields: detachedRows.map((r) => ({ key: r.key, label: r.label })),
  };
}

/** 没有任何结构行时的只读占位：内置「原始资料」袋（不落盘）。 */
function syntheticSourceRow(): EntryFieldView {
  return {
    id: '', key: SOURCE_FIELD.key, label: SOURCE_FIELD.label, type: SOURCE_FIELD.type,
    fill: SOURCE_FIELD.fill, position: 0,
    spec: { ...SOURCE_FIELD }, meta: sourceFieldMeta(), kind: 'field', parent: null, sort: 0,
  };
}

/**
 * 完整度：**只统计照常填的字段**。给「AI 帮我补全信息」当导航用。
 *
 * `optional` / `avoid` 两类字段既不计入 `total` 也不计入 `filled`——
 * 否则「还缺 N 项」会永远挂着一批用户主动决定不填的字段，导航就失效了。
 * 它们不会凭空消失：`excluded` 单独列出来，`excludedFilled` 记录其中已填了几个。
 *
 * v15：分母 = 全部叶子行（容器不是值、脱离行已移除）。没有模板可回退；
 * 没有行时按内置 source（optional，因此不计入分子分母）。
 */
export function completeness(
  entry: { values?: Record<string, unknown> } | null | undefined,
  rows?: EntryFieldView[] | null,
) {
  const list = rows && rows.length ? rows : [syntheticSourceRow()];
  const fields: ReadField[] = list
    .filter((r) => r.kind !== 'container' && !isDetachedField(r) && !isRetiredFieldRow(r))
    .map((r) => r.spec as unknown as ReadField);
  const valued = fields;
  const counted = valued.filter((d) => !isExcludedField(d));
  const excluded = valued.filter((d) => isExcludedField(d));
  const missing: ReadField[] = [];
  let filled = 0;
  for (const def of counted) {
    if (isBlank(entry?.values?.[def.key])) missing.push(def);
    else filled++;
  }
  const total = counted.length;
  return {
    filled,
    total,
    ratio: total ? Math.round((filled / total) * 100) : 0,
    missing,
    excluded: excluded.map((d) => ({ key: d.key, label: d.label, fill: fillPolicy(d), fillLabel: FILL_LABELS[fillPolicy(d) as keyof typeof FILL_LABELS] })),
    excludedFilled: excluded.filter((d) => !isBlank(entry?.values?.[d.key])).length,
  };
}