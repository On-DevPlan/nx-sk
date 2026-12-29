// 当前条目里可被 source 任务 @ 提及的 file 字段（任务 #200）。
//
// 为什么单独一个前端模块：卡片（SourceFieldControl）与 Peek（SourceDrawer）共用同一份
// 候选列表与「领取时展开」口径；TaskComposer 只管把候选画成 @ 菜单与胶囊。
import { expandFieldMentions, mentionIntro } from '../../../../../shared/fields/source/mention.ts';

export interface MentionField {
  entryId: string;
  key: string;
  label: string;
  /** 短介绍（file 字段 key + 附件名 + 可选评论）——@ 菜单副标题与胶囊悬浮预览都用它。 */
  intro: string;
  files: Array<{ id: string; name: string }>;
  comment?: string;
}

/** file 字段值 → 附件 id 数组（与 core/attachments.ts 的 fileIdsOf 同口径；前端拿不到 core）。 */
export function fileIdsOfValue(value: unknown): string[] {
  const raw = value === null || value === undefined ? [] : (Array.isArray(value) ? value : [value]);
  const out: string[] = [];
  for (const x of raw) {
    for (const piece of String(x ?? '').split(/[,，、;；]+/)) {
      const id = piece.trim();
      if (id && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** 从条目字段定义 / 值 / 结构（评论）/ 附件库拼出可 @ 的 file 字段清单。 */
export function buildMentionFields(input: {
  entryId?: unknown;
  fields?: unknown;
  values?: unknown;
  structure?: unknown;
  attachments?: unknown;
}): MentionField[] {
  const entryId = String(input.entryId || '').trim();
  if (!entryId) return [];
  const fields = Array.isArray(input.fields) ? input.fields : [];
  const values = (input.values && typeof input.values === 'object' ? input.values : {}) as Record<string, unknown>;
  const structure = Array.isArray(input.structure) ? input.structure : [];
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  const nameOf = new Map<string, string>();
  for (const rec of attachments) {
    const id = String((rec as { id?: unknown })?.id || '').trim();
    if (!id) continue;
    nameOf.set(id, String((rec as { name?: unknown })?.name || id));
  }
  const out: MentionField[] = [];
  for (const rawDef of fields) {
    const def = rawDef as { key?: unknown; label?: unknown; type?: unknown } | null;
    if (!def || String(def.type || '') !== 'file') continue;
    const key = String(def.key || '').trim();
    if (!key) continue;
    const ids = fileIdsOfValue(values[key]);
    const files = ids.map((id) => ({ id, name: nameOf.get(id) || id }));
    const node = structure.find((n) => String((n as { key?: unknown })?.key || '') === key) as
      { comments?: Array<{ text?: string }> } | undefined;
    const comment = Array.isArray(node?.comments) ? String(node!.comments![0]?.text || '') : '';
    const label = String(def.label || key);
    const intro = mentionIntro({ key, files, comment });
    out.push({ entryId, key, label, intro, files, ...(comment ? { comment } : {}) });
  }
  return out;
}

/** 把任务正文里的提及按当前候选清单展开成纯文本（命中不到的退回通用格式）。 */
export function expandWithMentionFields(text: unknown, fields: MentionField[] | null | undefined): string {
  const list = Array.isArray(fields) ? fields : [];
  return expandFieldMentions(text, (ref) => {
    const hit = list.find((f) => f.key === ref.key && (!f.entryId || !ref.entryId || f.entryId === ref.entryId))
      || list.find((f) => f.key === ref.key);
    if (!hit) return null;
    return { label: hit.label, files: hit.files, comment: hit.comment };
  });
}

/** @ 菜单的关键字过滤（字段名 / 字段 key / 短介绍都能搜）。 */
export function filterMentionFields(fields: MentionField[], query: string): MentionField[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return fields;
  return fields.filter((f) => `${f.label}\n${f.key}\n${f.intro}`.toLowerCase().includes(q));
}
