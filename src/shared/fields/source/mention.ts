// source 任务里的**文件字段提及**（任务 #200）：在任务正文里 @ 当前条目的某个 `file` 字段。
//
// 为什么需要一份共享语法（本文件零依赖，面板与 core 共用）：
//   · 输入时是胶囊（面板里显示 `@简历`），落盘的是可解析的 markdown 标记
//     `@[简历](nx-sk://field/<entryId>/<key>)`——复用 locator.ts 的字段定位符；
//   · 领取任务时（task list / 面板任务面板）要把它**转成纯文本**并带上 file 字段的短介绍
//     （字段 key + 该字段挂的附件名），让 AI / 人不看面板也知道 @ 的是哪个字段、里面有什么；
//   · 语法只此一份，不然输入、落盘、领取三处各写一遍正则迟早分叉。
//
// 目录：本文件只做纯字符串操作（不 import node / react），也不碰 store。
import { formatLocator, parseLocator } from '../../locator.ts';

/** 一条提及的解析结果（label 已反转义）。 */
export interface FieldMentionRef {
  entryId: string;
  key: string;
  label: string;
  /** 原文 token（用于从文本里定位 / 替换）。 */
  raw: string;
  index: number;
}

/** 解析提及时可补充的现场信息（由调用方按条目结构 / 附件库给出）。 */
export interface FieldMentionResolved {
  label?: string;
  /** 该 file 字段挂的附件（名字用来做短介绍）。 */
  files?: Array<{ id?: string; name?: string }>;
  /** 字段评论（v16 的 meta.comments）——有就给一句简短说明。 */
  comment?: string;
  /** 字段已不在条目里（被删 / 类型变了 / 条目没了）。 */
  missing?: boolean;
}

export type FieldMentionResolver = (ref: { entryId: string; key: string; label: string }) => FieldMentionResolved | null | undefined;

const MENTION_RE = /@\[((?:\\.|[^\]\\])*)\]\((nx-sk:\/\/field\/[^)\s]+)\)/g;

function escapeLabel(label: unknown): string {
  return String(label ?? '').replace(/\s+/g, ' ').trim().replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
}

function unescapeLabel(raw: string): string {
  return String(raw ?? '').replace(/\\([\\\]])/g, '$1');
}

/** 把字段提及写成落盘 token：`@[标签](nx-sk://field/<entryId>/<key>)`。 */
export function formatFieldMention(entryId: string, key: string, label: string): string {
  const loc = formatLocator({ kind: 'field', entryId: String(entryId), key: String(key) });
  return `@[${escapeLabel(label)}](${loc})`;
}

/** 从 token 里解出 entryId / key / label；不是本格式返回 null。 */
export function parseFieldMention(raw: string): { entryId: string; key: string; label: string } | null {
  const s = String(raw ?? '');
  const m = /^@\[((?:\\.|[^\]\\])*)\]\((.+)\)$/.exec(s);
  if (!m) return null;
  const parts = parseLocator(m[2]);
  if (!parts || parts.kind !== 'field' || !parts.entryId || !parts.key) return null;
  return { entryId: parts.entryId, key: parts.key, label: unescapeLabel(m[1]) };
}

/** 找出文本里全部字段提及（按出现顺序，带原文下标）。脏输入不抛。 */
export function findFieldMentions(text: unknown): FieldMentionRef[] {
  const src = String(text ?? '');
  const out: FieldMentionRef[] = [];
  MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_RE.exec(src))) {
    const parts = parseLocator(m[2]);
    if (!parts || parts.kind !== 'field' || !parts.entryId || !parts.key) continue;
    out.push({
      entryId: parts.entryId,
      key: parts.key,
      label: unescapeLabel(m[1]),
      raw: m[0],
      index: m.index,
    });
  }
  return out;
}

/** 文本里有没有字段提及（快速判断；常见文本直接 false）。 */
export function hasFieldMentions(text: unknown): boolean {
  const s = String(text ?? '');
  return s.includes('@[') && s.includes('nx-sk://field/');
}

/** file 字段 / 提及的短介绍：字段 key + 附件名（+ 可选评论的第一句）。 */
export function mentionIntro(input: {
  key: string;
  files?: Array<{ id?: string; name?: string }>;
  comment?: unknown;
  missing?: boolean;
}): string {
  const key = String(input.key || '');
  if (input.missing) return `file 字段 ${key}（字段已不存在）`;
  const names = (input.files || [])
    .map((f) => String(f?.name || f?.id || '').trim())
    .filter(Boolean);
  const parts: string[] = [`file 字段 ${key}`];
  const comment = String(input.comment ?? '').replace(/\s+/g, ' ').trim();
  if (comment) parts.push(`说明：${comment.length > 60 ? `${comment.slice(0, 60)}…` : comment}`);
  parts.push(names.length ? `附件：${names.join('、')}` : '暂无附件');
  return parts.join('，');
}

/**
 * 领取任务时的转换：把正文里的 `@[标签](nx-sk://field/…)` 全部换成**纯文本**
 * `@标签（file 字段 <key>，附件：a.pdf、b.pdf）`。resolve 不给时退回「@标签（file 字段 key，暂无附件）」。
 */
export function expandFieldMentions(text: unknown, resolve?: FieldMentionResolver): string {
  const src = String(text ?? '');
  if (!hasFieldMentions(src)) return src;
  return src.replace(MENTION_RE, (raw, escLabel: string, loc: string) => {
    const parts = parseLocator(loc);
    if (!parts || parts.kind !== 'field' || !parts.entryId || !parts.key) return raw;
    const tokenLabel = unescapeLabel(escLabel);
    let hit: FieldMentionResolved | null | undefined = null;
    try {
      hit = resolve ? resolve({ entryId: parts.entryId, key: parts.key, label: tokenLabel }) : null;
    } catch {
      hit = null;
    }
    const label = String(hit?.label || tokenLabel || parts.key);
    const intro = mentionIntro({
      key: parts.key,
      files: hit?.files || [],
      comment: hit?.comment,
      missing: hit?.missing === true,
    });
    return `@${label}（${intro}）`;
  });
}

/** 展示用：把标记换成 `@标签`（标题 / 摘要里不露 locator）。 */
export function mentionsToDisplay(text: unknown): string {
  const src = String(text ?? '');
  if (!hasFieldMentions(src)) return src;
  return src.replace(MENTION_RE, (raw, escLabel: string, loc: string) => {
    const parts = parseLocator(loc);
    if (!parts || parts.kind !== 'field' || !parts.entryId || !parts.key) return raw;
    return `@${unescapeLabel(escLabel)}`;
  });
}
