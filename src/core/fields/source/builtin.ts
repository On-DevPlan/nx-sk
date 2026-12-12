// 「原始资料」袋：内置字段常量与唯一的补全规则（最底层，不依赖其它片段）。

/**
 * v16：内置「原始资料」的 key 是**固定哈希常量**——它不参与用户命名，也不随条目变。
 * 所有条目共用同一个 key（唯一性按 (entry_id, key) 判定），这样 `row.key === SOURCE_FIELD.key`
 * 这一条判据在迁移前后都成立。取 `f_` + sha1('nx-sk:builtin:source')[0:16]。
 */
export const SOURCE_KEY = 'f_f468dff5ba349688';

/** v16 之前内置袋的 key（字面量 'source'）。只给迁移脚本认旧行用。 */
export const LEGACY_SOURCE_KEY = 'source';

/** 这一行的 key 是不是内置「原始资料」袋（新旧两种写法都认）。 */
export function isSourceKey(key: unknown): boolean {
  const k = String(key ?? '');
  return k === LEGACY_SOURCE_KEY || k === SOURCE_KEY;
}

/**
 * 「原始资料」字段：**每个条目都自带一个**的乱入袋。
 *
 * 为什么每个条目都要有：真实数据几乎从不是「一次填对」的——邮件、截图、PDF 摘录、
 * 一段手抄的表，全都先有个「还没整理」的阶段。没有这个袋子，用户只有两个坏选择：
 * 把乱数据硬塞进结构化字段（把结构搞脏），或者干脆不存（信息丢了）。
 * 有了它，**先乱入、后整理**就成立了：杂乱资料原样落袋，agent 或人再按字段字典整理。
 *
 * 三条设计取舍：
 *   - **只增不删**：袋里的东西是「原始证据」，整理完也留着（对齐字段后可标注已整理）。
 *   - **不计完整度**（fill: optional）：它是暂存区，不是「该填的格子」——
 *     完整度是「你真正该填什么」的导航，混进暂存区就废了。
 *   - **不放密文**：整袋加密会让「看清单」都要密钥。敏感内容另去「密钥」条目。
 *
 * 0.45+：**它不占组**。袋自己就是一块 UI（底部折叠条 → 右侧抽屉），
 * 用不着再套一层「原始资料」组容器——组是给「几个字段想被一个标题括起来」用的，
 * 袋子不属于这一类。旧模型里的 `sourceGroup` 会被解散，成员回到平铺区。
 *
 * v16：描述不再是列（hint），而是挂在结构行上的**评论**（meta.comments）。
 */
export const SOURCE_FIELD = Object.freeze({
  key: SOURCE_KEY,
  label: '原始资料',
  type: 'source',
  fill: 'optional',
} as const);

/** 新建「原始资料」行时写进 meta.comments 的第一条评论（原 hint 的位置）。 */
export const SOURCE_COMMENT = '杂乱资料先原样丢进来（粘贴文字 / 拖文件），之后由 agent 或人按字段字典整理进上面的字段';

/** 内置「原始资料」行的 meta（评论数组）。 */
export function sourceFieldMeta(): Record<string, unknown> {
  return { comments: [{ id: 'c_source', text: SOURCE_COMMENT }] };
}

/** 旧模型给袋子套的那层组容器（key）。留着只为解散它。 */
export const LEGACY_SOURCE_GROUP_KEY = 'sourceGroup';

/**
 * 「原始资料」字段的**唯一内置规则**：每个有内容的条目模板都自带 source 袋，缺了就补。
 *
 * 与 `normalizeDefTree` 同属「条目模板不变量」，三处入口（instantiateTemplate /
 * addTemplate / normalizeTemplate）都只调它，内置规则不可能有第二份——
 * 这正是「每个结构自带」的含义：不是模板里的一个可选字段，而是**结构本身的一部分**。
 *
 * @param {{skip?: boolean}} [opts] 空白模板不补：它只是「无模板」的占位，不承载内容
 */
export function ensureSourceBuiltin<F extends { key: string; type?: string; parent?: string | null }>(
  fields: F[] | null | undefined,
  { skip }: { skip?: boolean } = {},
): F[] {
  const out: F[] = [...(fields || [])];
  if (skip === true) return out;
  if (!out.some((f) => String(f.key) === SOURCE_FIELD.key)) out.push({ ...SOURCE_FIELD } as unknown as F);
  // 袋是收尾用的乱入区：它**不属于任何容器**（结构树上挂在根），旧模型把它塞在 sourceGroup 里。
  return out
    .filter((f) => String(f.key) !== LEGACY_SOURCE_GROUP_KEY)
    .map((f) => (String(f.key) === SOURCE_FIELD.key ? { ...f, parent: null } : f));
}
