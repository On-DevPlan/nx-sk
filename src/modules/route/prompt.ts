// 候选 → 出站 payload 的**唯一实现**（任务 #96）。
//
// 为什么单独一个文件：`--dry-run` 打印的必须是真实会发出去的那份东西，
// 而不是「另写一段描述」。只要 payload 只在这里生成，dry-run 就不可能与实际请求漂移。
//
// 外发纪律（用户已确认）：只发 标题 + desc + tag（外加子条目数这个结构性提示）。
// **不发**字段 key / label、不发字段值、不发附件名——下面 candidateText 的入参只有
// StoreEntry 的 title/desc/tags，结构上就够不到 values。
import type { StoreEntry } from '../../core/store.ts';

/** jevmodel.org 的 choice 选项上限（最保守口径；来源冲突时取小）。 */
export const MAX_CHOICE_OPTIONS = 20;
/** 留给 SELF / NONE 两个哨兵后，一层最多放多少个真实子条目。 */
export const MAX_CHILDREN = MAX_CHOICE_OPTIONS - 2;
/** 默认 desc 截断长度：长 desc 会把单次请求撑大、变贵。 */
export const DEFAULT_DESC_MAX = 120;

export const SELF = 'SELF';
export const NONE = 'NONE';

/** 条目 → 一句候选说明：标题 —— 说明 #tag · N 个子条目。 */
export function candidateText(entry: StoreEntry, childCount: number, descMax = DEFAULT_DESC_MAX): string {
  const title = String(entry.title || '（无名）');
  const rawDesc = String(entry.desc || '').trim();
  const desc = rawDesc
    ? (rawDesc.length > descMax ? `${rawDesc.slice(0, descMax)}…` : rawDesc)
    : '（未写说明）';
  const tags = (entry.tags || []).map(String).filter(Boolean);
  const tagPart = tags.length ? ` #${tags.join(' #')}` : '';
  const kidPart = childCount > 0 ? ` · ${childCount} 个子条目` : '';
  return `${title} —— ${desc}${tagPart}${kidPart}`;
}

/** 出站 state：所有 question 共享同一份（这是「一层一次请求」省 token 的前提）。 */
export function stateOf(q: string): string {
  return [
    `用户要找：${q}`,
    '这是一个本机条目库的目录树；下面每个候选的说明由条目的标题、一句话说明（desc）与标签组成。',
    '只判断「哪个候选最接近用户要找的东西」，不要生成文字。',
  ].join('\n');
}

/** 一层的 question 指令。where 是当前节点的路径文字（根时为空）。 */
export function instructionsOf(q: string, where: string, hasSelf: boolean): string {
  const at = where ? `当前在「${where}」下面。` : '当前在目录根下。';
  const self = hasSelf ? '如果当前这条条目本身就是答案，选 SELF。' : '';
  return `${at}用户要找：${q}。哪个候选最接近？${self}这一支都不合适就选 NONE。`;
}

/** 关键词切词：ASCII 词 + 中文按 2 字滑窗（中文没有空格，整段匹配太粗）。 */
export function termsOf(q: string): string[] {
  const text = String(q || '').toLowerCase();
  const out: string[] = [];
  for (const m of text.matchAll(/[a-z0-9_]+/g)) out.push(m[0]);
  for (const m of text.matchAll(/[一-鿿]+/g)) {
    const run = m[0];
    if (run.length <= 2) { out.push(run); continue; }
    for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2));
  }
  return [...new Set(out.filter((t) => t.length > 0))];
}

/** 文本与查询的词重叠计数（heuristic 后端与扇出预筛共用一份）。 */
export function overlapScore(text: string, terms: string[]): number {
  const hay = String(text || '').toLowerCase();
  if (!hay) return 0;
  let n = 0;
  for (const t of terms) if (hay.includes(t)) n += 1;
  return n;
}

/**
 * 扇出预筛：一个节点的子条目超过 MAX_CHILDREN 时，按词重叠取前 N。
 * 返回保留列表与被丢弃的条数（结果里如实标出来，免得「漏了东西」看不出来）。
 */
export function prefilterKids(
  kids: StoreEntry[],
  q: string,
  childCountOf: (e: StoreEntry) => number,
  descMax = DEFAULT_DESC_MAX,
): { kept: StoreEntry[]; dropped: number } {
  if (kids.length <= MAX_CHILDREN) return { kept: kids, dropped: 0 };
  const terms = termsOf(q);
  const ranked = kids
    .map((e, i) => ({ e, i, s: overlapScore(candidateText(e, childCountOf(e), descMax), terms) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_CHILDREN)
    .sort((a, b) => a.i - b.i); // 保留原有目录顺序，分数只决定「谁留下」
  return { kept: ranked.map((x) => x.e), dropped: kids.length - MAX_CHILDREN };
}

/** 出站 payload 的形状（与 SDK 序列化后的 JSON 对齐；dry-run 打印的就是它）。 */
export interface RoutePayload {
  state: string;
  model: string;
  questions: Record<string, {
    type: 'choice';
    instructions: string;
    criteria: Record<string, string>;
  }>;
}

export interface PayloadAsk {
  question: string;
  instructions: string;
  criteria: Record<string, string>;
}

/** asks → 完整出站 payload。state 从 q 生成（所有 question 共享）。 */
export function toPayload(q: string, model: string, asks: PayloadAsk[]): RoutePayload {
  const questions: RoutePayload['questions'] = {};
  for (const a of asks) {
    questions[a.question] = { type: 'choice', instructions: a.instructions, criteria: a.criteria };
  }
  return { state: stateOf(q), model, questions };
}
