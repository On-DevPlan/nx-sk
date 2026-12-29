// 领取任务时把正文里的 file 字段提及展开成纯文本（任务 #200）。
//
// 语法与展开格式在 shared/fields/source/mention.ts；这里只做「按库里的真实结构补现场信息」：
//   · 被 @ 的字段现在叫什么（label 可能改过）；
//   · 这个 file 字段挂了哪些附件（附件名）；
//   · 字段评论（v16 meta.comments）里第一句说明。
// 只读 store / 结构行，不写盘、不改原文（「原文不改」是 source 任务的硬约束）。
import type { EntryFieldView, Store } from '../../store-shape.ts';
import { commentsOf } from '../../store-shape.ts';
import { fileIdsOf } from '../../attachments.ts';
import { expandFieldMentions, hasFieldMentions } from '../../../shared/fields/source/mention.ts';
import type { FieldMentionResolved } from '../../../shared/fields/source/mention.ts';

/** 从 store 的条目 + 结构行 + 附件表里解析一条提及的现场信息。 */
function resolveFromStore(
  store: Store,
  structures: Map<string, EntryFieldView[]>,
  ref: { entryId: string; key: string },
): FieldMentionResolved {
  const entry = store.entries.find((e) => String(e.id) === String(ref.entryId));
  const row = (structures.get(ref.entryId) || []).find(
    (r) => r.kind !== 'container' && String(r.key) === String(ref.key),
  );
  if (!entry || !row) return { missing: true };
  const ids = fileIdsOf(entry.values?.[ref.key]);
  const files = ids.map((id) => {
    const rec = store.files.find((f) => String(f.id) === id);
    return { id, name: String(rec?.name || id) };
  });
  const comment = commentsOf(row.meta)[0]?.text || '';
  return { label: String(row.label || ''), files, comment };
}

/** 展开一段 source 任务正文（store 版：task list 等跨条目队列用）。 */
export function expandSourceMentions(store: Store, structures: Map<string, EntryFieldView[]>, text: unknown): string {
  const src = String(text ?? '');
  if (!hasFieldMentions(src)) return src;
  return expandFieldMentions(src, (ref) => resolveFromStore(store, structures, ref));
}

/**
 * 展开一段正文（条目读出口版：`entryFields` + `values` + `files` 已经在 getEntry 的返回里）。
 * `entry` 的宽松形状让 core 与测试都能直接传 getEntry 的结果。
 */
export function expandEntryMentions(entry: {
  entryFields?: Array<{ key?: string; label?: string; type?: string }>;
  values?: Record<string, unknown>;
  files?: Record<string, { name?: string }>;
  structure?: Array<{ key?: string; comments?: Array<{ text?: string }> }>;
} | null | undefined, text: unknown): string {
  const src = String(text ?? '');
  if (!hasFieldMentions(src)) return src;
  const defs = Array.isArray(entry?.entryFields) ? entry!.entryFields! : [];
  const values = entry?.values || {};
  const fileMap = entry?.files || {};
  const structure = Array.isArray(entry?.structure) ? entry!.structure! : [];
  return expandFieldMentions(src, (ref) => {
    const def = defs.find((d) => String(d.key) === String(ref.key));
    if (!def) return { missing: true };
    const ids = fileIdsOf(values[String(def.key)]);
    const files = ids.map((id) => ({ id, name: String(fileMap[id]?.name || id) }));
    const node = structure.find((n) => String(n.key) === String(ref.key));
    const comment = Array.isArray(node?.comments) ? String(node!.comments![0]?.text || '') : '';
    return { label: String(def.label || ''), files, comment };
  });
}
