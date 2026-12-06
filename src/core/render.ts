// 纯渲染逻辑（不碰磁盘、不碰平台）——值格式化、条目序列化、条目模板全量视图。
// 放 core 是为了能单测：这些函数决定了「读出去的形状」，是最该被钉住的契约。
//
// 这里**不解密**：解密需要密钥（异步、且属于安全边界），所以由调用方把一个
// `decrypt(blob) => 明文` 传进来（core/vault.js 的 `sensitiveViewer` 负责造它）。
// 这样 render 保持纯函数，而「什么时候允许看明文」仍然只有一个决策点。
import { FILL_LABELS, fillPolicy, isExcludedField, isSensitiveField } from './fields.ts';
// 值的「空/非空」判据与密文展示只有一个实现（P2 下沉，见 core/values.ts / core/sensitive.ts）；
// 这里 re-export，老的 `from './render.ts'` 导入点不受影响。
import { isBlank, isPlainRow, isStoredEmpty } from './values.ts';
import { displaySensitive } from './sensitive.ts';
import { behaviorOf } from './fields/registry.ts';
import { grillBrief } from './fields/grill/index.ts';
import type { FieldDef, TableColumnDef } from '../shared/fields/types.ts';
import type { SerializedEntry } from '../shared/model.ts';
import type { EntryFieldView } from './store-shape.ts';
import { isDetachedField } from './store-shape.ts';
// 版式（块布局）的对齐规则也只有一份：读出去之前先按当前字段自愈一遍，
// 面板与 CLI 才看到同一份「现在实际怎么摆」。
import { isGroupDef } from '../shared/fields/structure.ts';
import { defsToTree, isContainerDef } from '../shared/defTree.ts';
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
  columns?: TableColumnDef[] | unknown | null;
  totals?: unknown;
  summary?: boolean;
  maxRows?: number | null;
  kind?: string;
  fill?: unknown;
  sensitive?: unknown;
  /** 任务 #20：读路径按条目结构行附加的出身标记（true=模板行，false=扩展行）；存储里不落。 */
  template?: boolean;
}

/**
 * 条目模板定义的读取侧形状。
 *
 * 这里区分「永远存在」与「真正可选」：除 `layout` 外，store 归一化后这些键一定在
 * （见 core/store.ts 的 StoreTemplate / normalizeTemplate）；`layout` 在播种草稿、
 * 归一之前可能没有，读路径会过 reconcileLayout 自愈。
 */
export interface TemplateLike {
  id: string;
  title: string;
  description: string;
  order: number;
  template: string | null;
  titleField: string | null;
  titleLabel: string;
  // v9：模板默认标签；旧草稿/测试夹具可能没有，读取侧按空数组处理。
  tags?: string[] | null;
  // 0.42：分组不是条目模板级字段——组是 `fields` 里 type='group' 的一条（keys 引用成员）。
  layout?: unknown;
  fields: ReadField[];
}

/**
 * 条目的读取侧形状。归一化后 id/template/title/tags/values/时间戳全都在
 * （见 core/store.ts 的 StoreEntry），所以这里不留可选。
 */
export interface EntryLike {
  id: string;
  template: string;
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
  // 引用文档（debug）：计数 + locator 列表，**不展开被引用内容**（台账不刷屏）
  const refDoc = value as { refs?: unknown };
  if (typeof value === 'object' && Array.isArray(refDoc.refs)) {
    const refs = refDoc.refs as unknown[];
    return refs.length ? `引用 ${refs.length} 个：${refs.map(String).join('、')}` : '';
  }
  // 表格文档：按「列名=值 · 列名=值；下一行」压成一行（template dump 的表格放不下多行版）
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
    // 结构清单的行：`k=v · k=v；k=v` 压成一行——template dump 的表格里放不下多行版
    if (value.length && value.every((x) => isPlainRow(x))) {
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
 * 条目的**唯一序列化出口**（面板、`entry list`、`template dump` 共用一份）。
 * 两个出口各写一遍序列化，迟早会分叉成「CLI 看得到、面板看不到」。
 *
 * v3：传 `ownRows`（条目自身结构行）时按**行**序列化——扩展行里的值也带得出去，
 * 字典改了 label 也不回刷存量条目；不传则退回条目模板字典（旧行为，纯函数调用方不受影响）。
 */
export function serializeEntry(
  template: TemplateLike,
  entry: EntryLike,
  { mask = false, decrypt, ownRows }: { mask?: boolean; decrypt?: (blob: unknown) => string; ownRows?: EntryFieldView[] | null } = {},
): SerializedEntry {
  // 任务 #20：脱离行（meta.detached）不进 defs——不序列化、不渲染、不计完整度；
  // 单独输出 detachedFields 清单给面板的「已脱离」管理条（restore 入口）。
  // defs 带上出身标记（template），面板的移除入口据此区分「脱离」与「硬删」文案。
  const liveRows = ownRows ? ownRows.filter((r) => !isDetachedField(r)) : null;
  const detachedRows = ownRows ? ownRows.filter((r) => isDetachedField(r)) : [];
  // v12：容器行没有值、也没有字段类型——它不是「一行字段」，读侧从这里起就摘掉。
  const valueRows = liveRows ? liveRows.filter((r) => r.kind !== 'container') : null;
  const rawDefs: ReadField[] = valueRows
    ? valueRows.map((r) => ({ ...(r.spec as unknown as ReadField), template: r.templateFieldId != null }))
    : template.fields;
  // 归属（`group`）是读侧投影：v13 起它就在每一行自己的 `parent` 上（模板行取定义上的 parent）。
  // 读侧（面板块、`entry get`）一直要「这条字段属于哪组」，这里统一算一次。
  const parentOfKey = new Map<string, string | undefined>();
  if (liveRows) {
    for (const r of liveRows) parentOfKey.set(r.key, r.parent ?? undefined);
  } else {
    for (const d of template.fields) parentOfKey.set(String(d.key), (d as { parent?: string | null }).parent ?? undefined);
  }
  const fallbackGroup = template.fields.find((f) => isContainerDef(f))?.key;
  // 容器不是「一行字段」：它没有值、不该出现在表单/读侧。标题由 `groups` 下发。
  const defs: ReadField[] = rawDefs
    .filter((d) => !isContainerDef(d) && !isGroupDef(d as unknown as FieldDef))
    .map((d) => ({
      ...d,
      group: parentOfKey.get(String(d.key)) || fallbackGroup,
    }) as ReadField);
  const c = completeness(template, entry, liveRows);
  const values: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = entry.values?.[def.key];
    // 这里用 isStoredEmpty 而不是 isBlank：空表（有列没行）要带出去，否则骨架丢失
    if (isStoredEmpty(raw)) { values[def.key] = null; continue; }
    if (def.type === 'entrylist' && Array.isArray(raw)) {
      values[def.key] = behaviorOf(def.type).reveal(def, raw, { mask, decrypt });
      continue;
    }
    // 表格读出去永远是**自描述的完整文档**：columns / rows / 可选 totals。
    // 列存在数据里，所以读的人（面板、agent、导出）不必再去查条目模板字典才知道有哪些列。
    if (def.type === 'table') {
      values[def.key] = behaviorOf(def.type).reveal(def, raw, { mask, decrypt });
      continue;
    }
    // 对齐单：读出去也先归一（旧文档、agent 手写的最小形状都能被面板接住）。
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
    template: entry.template,
    title: entry.title,
    // v10：desc 是条目自身的属性（不是字段），面板/CLI/导出都从这一处拿。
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
    // 与 missing 并列：这些是**主动不填**的字段，不是「还没填」。
    // 两者混在一起会让「补全清单」和「不填清单」分不开。
    excluded: c.excluded,
    values,
    // v3：条目自身的字段定义（有结构行时=行，含扩展字段；没有时回退条目模板字典）。
    // 面板的块渲染必须跟着它走——只读字典的话，条目内新加的扩展字段渲染不出来。
    // 任务 #20：脱离行不在其中（defs 已过滤），每项带 template 出身标记供移除入口分文案。
    entryFields: defs as unknown as FieldDef[],
    // 任务 #20：从本条目脱离的模板字段清单（值仍住在 field_data，restore 即回）。
    detachedFields: detachedRows.map((r) => ({ key: r.key, label: r.label })),
  };
}

/**
 * 完整度：**只统计照常填的字段**。给「AI 帮我补全信息」当导航用。
 *
 * `optional` / `avoid` 两类字段既不计入 `total` 也不计入 `filled`——
 * 否则「还缺 N 项」会永远挂着一批用户主动决定不填的字段，导航就失效了。
 * 它们不会凭空消失：`excluded` 单独列出来，`excludedFilled` 记录其中已填了几个
 * （用户可能没改策略却还是填了值，这个数能提示策略该更新了）。
 *
 * v3：传 `ownRows` 时只统计条目**出身模板**的行（templateFieldId 非 NULL）——
 * 扩展字段是「大胆写」写出来的，不该反过来欠用户一个「未填」。
 * 任务 #20：脱离行（meta.detached）同样不统计——从本条目移除的字段不该再欠一个「未填」。
 */
export function completeness(
  template: TemplateLike | null | undefined,
  entry: { values?: Record<string, unknown> } | null | undefined,
  ownRows?: EntryFieldView[] | null,
) {
  const fields: ReadField[] = ownRows
    ? ownRows.filter((r) => r.kind !== 'container' && r.templateFieldId != null && !isDetachedField(r)).map((r) => r.spec as unknown as ReadField)
    : (template?.fields || []).filter((d) => !isContainerDef(d) && !isGroupDef(d as unknown as FieldDef));
  // 组字段是**容器**不是值：它没有可填的内容，不能进分母（否则一个空组能凭空把完成度拉低）。
  // ext 是**系统字段**（这一条自己的版式与顺序）：它不是「该填的格子」，
  // 既不该进分母，也不该被算成「主动不填」——那个清单说的是用户自己的取舍。
  const valued = fields.filter((d) => !isGroupDef(d) && d.type !== 'group');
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

/** 条目模板的纯数据视图：所有条目 + 全部字段（含未填），供 `template dump` 与面板用。 */
export function dumpTemplate(
  template: TemplateLike,
  entries: EntryLike[],
  { mask = false, decrypt, structures }: { mask?: boolean; decrypt?: (blob: unknown) => string; structures?: Map<string, EntryFieldView[]> } = {},
) {
  const mine = entries.filter((e) => e.template === template.id);
  // v13：模板字典是结构树。对外仍给 {id,title} 的 groups + 字段上的 group（读侧投影）。
  const tree = defsToTree(template.fields as unknown as Parameters<typeof defsToTree>[0]);
  const parentOf = new Map(tree.filter((r) => r.parent).map((r) => [r.key, String(r.parent)]));
  const kidsOf = (p: string) => tree.filter((r) => r.parent === p).map((r) => r.key);
  return {
    template: {
      id: template.id,
      title: template.title,
      description: template.description,
      order: template.order,
      template: template.template,
      blank: (template as { blank?: boolean }).blank === true,
      titleField: template.titleField,
      titleLabel: template.titleLabel,
      tags: template.tags || [],
      fields: template.fields.length,
    },
    // 分组清单 = 容器行（v13）：对外仍给 {id,title}，CLI/面板的读法不变。
    groups: tree.filter((r) => r.kind === 'container').map((r) => ({ id: r.key, title: String(r.props.title || r.label) })),
    // 正文版式：分组面板的顺序、每块的位置/宽度/高度（按断点）。字段增删后在这里
    // 对齐一次，所以读到的永远能直接渲染——不会出现「引用了已删字段的空块」。
    fields: template.fields.map((x) => (isContainerDef(x) ? {
      // 容器行：**只读投影**成旧的 group+keys 形状（模板编辑器过渡期还在读）。
      key: x.key,
      label: (x as { props?: { title?: string } }).props?.title || x.label,
      type: 'group',
      keys: kidsOf(String(x.key)),
      group: (x as { parent?: string | null }).parent || undefined,
      hint: x.hint || '',
      options: null, fields: null, columns: null, totals: null,
      summary: undefined, maxRows: null, sensitive: false,
      fill: 'normal', fillLabel: FILL_LABELS.normal,
    } : {
      key: x.key,
      label: x.label,
      type: x.type,
      // 归属是读侧投影：就在定义自己的 parent 上。
      group: parentOf.get(x.key) || undefined,
      keys: undefined,
      hint: x.hint || '',
      options: x.options || null,
      // 结构清单的列（子字段）必须跟着字典出去，否则面板渲染不出列、agent 不知道行里该有什么键
      fields: x.fields || null,
      // 表格的列（带类型/公式）与统计行同理：不知道列定义，agent 只能瞎猜行里能写什么
      columns: x.columns || null,
      totals: x.totals || null,
      summary: x.summary === false ? false : undefined,
      maxRows: x.maxRows || null,
      sensitive: isSensitiveField(template, x.key),
      // 填写策略要跟着字段字典出去，否则面板与 agent 不知道哪个格子「不用填」
      fill: fillPolicy(x),
      fillLabel: FILL_LABELS[fillPolicy(x) as keyof typeof FILL_LABELS],
    })),
    count: mine.length,
    entries: mine.map((e) => serializeEntry(template, e, { mask, decrypt, ownRows: structures?.get(e.id) })),
  };
}

