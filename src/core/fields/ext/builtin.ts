// 「条目扩展」字段：**每个条目模板都自带一个**的系统字段，存这一条自己的版式与排序。
//
// 与「原始资料」袋同一条纪律（见 source-bag.ts）：内置字段不是「模板里的一个可选字段」，
// 而是**结构本身的一部分**——每个非空白条目模板都自带，缺了就补。
//
// 为什么每个条目模板都要有：版式与顺序是**这一条**的显示关系。同一个模板下的每一条，
// 内容不同、想摆的样子也不同；把版式存在模板上就等于让所有人共用一份编排
// （改一条动全部）。所以它必须能**按条目各持一份**——写时复制模型下，
// 「模板自带字段 + 每条条目各存一份值」正是这个形状。
//
// 它是系统字段：面板不渲染、人不填（`fill: avoid` → 不进完整度）；
// 写入只有面板拖块与 `entry update --layout` 两条路。
import { EXT_FIELD_KEY, EXT_FIELD_LABEL } from '../../../shared/fields/ext/index.ts';

export const EXT_FIELD = Object.freeze({
  key: EXT_FIELD_KEY,
  label: EXT_FIELD_LABEL,
  type: 'ext',
  // 系统字段不是「该填的格子」——它不进完整度，也不欠用户一个「未填」。
  fill: 'avoid',
  hint: '系统字段：存本条目的版式与字段排序（面板里拖出来的）。不用手填，也不用删。',
} as const);

/** ext 字段的**组字段 key**（内部标识；与 ext 字段的 key 不同名，避免撞车）。 */
export const EXT_GROUP_KEY = 'extGroup';

export const EXT_GROUP = Object.freeze({ key: EXT_GROUP_KEY, label: EXT_FIELD_LABEL, title: EXT_FIELD_LABEL } as const);

/**
 * 「条目扩展」字段的**唯一内置规则**：每个有内容的条目模板都自带 ext 字段，缺了就补。
 *
 * 与 `ensureSourceBuiltin` 同一口径：它是结构的一部分，不是可选字段。
 * 空白模板不补（它只是「无模板」的占位，不承载内容）。
 */
export function ensureExtBuiltin<F extends { key: string; type?: string; keys?: unknown; label?: string }>(
  fields: F[] | null | undefined,
  { skip }: { skip?: boolean } = {},
): F[] {
  const out: F[] = [...(fields || [])];
  if (skip === true) return out;
  if (!out.some((f) => String(f.key) === EXT_FIELD_KEY)) out.push({ ...EXT_FIELD } as unknown as F);
  // 组字段缺失就补在末尾（ext 字段的家）。
  if (!out.some((f) => String(f.key) === EXT_GROUP_KEY)) {
    out.push({ key: EXT_GROUP_KEY, label: EXT_GROUP.label, type: 'group', keys: [EXT_FIELD_KEY] } as unknown as F);
    return out;
  }
  // 组在、但 ext 字段被挪进了别的组：把它收回自己的组（ext 字段唯一的家）。
  return out.map((f) => {
    if (String(f.key) !== EXT_GROUP_KEY) {
      if (Array.isArray((f as { keys?: unknown }).keys)) {
        const keys = ((f as { keys?: string[] }).keys || []).filter((k) => k !== EXT_FIELD_KEY);
        return { ...f, keys } as F;
      }
      return f;
    }
    const keys = Array.isArray((f as { keys?: unknown }).keys) ? ((f as { keys?: string[] }).keys || []).map(String) : [];
    return { ...f, keys: keys.includes(EXT_FIELD_KEY) ? keys : [...keys, EXT_FIELD_KEY] } as F;
  });
}
