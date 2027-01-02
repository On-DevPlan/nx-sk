// 文档模式的**页面链接**共享词法（任务 #218）：@ 提及搜索、[[双链]]占位符、文档提问任务、DSH 提示词。
//
// 为什么单独一个共享模块（零依赖，浏览器与 Node 单测共用）：
//   · @ 提及与 [[...]] 都是「文本 → 链接」的纯解析，入口（DocTextBlock / DocBoard）与单测各写
//     一遍正则迟早分叉；
//   · 文档提问要落进 source 袋，任务文本里必须带「第几行附近」的位置信息——拼装口径只此一份；
//   · DSH 提示词分两层：`<nx-sk>...</nx-sk>` 里是系统上下文（条目 / 位置 / 命令 / 纪律），
//     块外是用户要求（用户要求永远大于系统上下文），测试钉住这个层级。
//
// 本文件只做字符串操作，不 import node / react，也不碰 store。
import { formatLocator, parseLocator } from './locator.ts';

// ---------------------------------------------------------------------------
// @ 提及（页面链接搜索）
// ---------------------------------------------------------------------------

/** 光标前正在输入的 `@关键字` 范围（start = `@` 的下标，end = 光标）。 */
export interface MentionQuery {
  start: number;
  end: number;
  query: string;
}

/**
 * 光标前的文本是不是落在 `@关键字` 里。
 * 规则：`@` 在行首，或前一个字符不是 ASCII 单词字符 / `@`（所以 `a@b` 邮箱不会误触发，
 * 中文 `看@项目` 会触发）；关键字不含空白与 `@`。
 */
export function mentionQueryAt(text: unknown, caret: number): MentionQuery | null {
  const src = String(text ?? '');
  const pos = Math.max(0, Math.min(Number.isFinite(caret) ? Math.trunc(caret) : src.length, src.length));
  const before = src.slice(0, pos);
  const m = /(?:^|[^\w@])@([^\s@]*)$/.exec(before);
  if (!m) return null;
  const query = m[1];
  const start = pos - query.length - 1;
  if (start < 0) return null;
  return { start, end: pos, query };
}

/** 从 `@[标签](locator)` 或裸 locator 里取出去重后的引用定位符；脏值不抛。 */
export function refLocatorsOf(value: unknown): string[] {
  if (!value) return [];
  let list: unknown[] = [];
  if (typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as { refs?: unknown }).refs)) {
    list = (value as { refs: unknown[] }).refs;
  } else if (Array.isArray(value)) {
    list = value;
  } else if (typeof value === 'string') {
    list = [value];
  }
  const out: string[] = [];
  for (const raw of list) {
    const text = String(raw ?? '').trim();
    if (!text || out.includes(text)) continue;
    if (parseLocator(text) || /^https?:\/\//i.test(text) || /^file:\/\//i.test(text)) out.push(text);
  }
  return out;
}

// ---------------------------------------------------------------------------
// [[双链]]：标题当写作提示词（参考 nx-kn 的 [[标题]] 占位思想）
// ---------------------------------------------------------------------------

export interface WikilinkToken {
  /** 方括号里的标题（已 trim）。 */
  title: string;
  /** 原文 `[[标题]]`。 */
  raw: string;
  /** 在文本里的起始下标。 */
  index: number;
}

/** 标题上限：太长的不是标题，是误输入（避免把整段正文拉成条目名）。 */
export const WIKILINK_MAX_TITLE = 120;

const WIKILINK_RE = /\[\[([^\[\]\r\n]{1,120})\]\]/g;

/** 找出文本里的全部 `[[标题]]`（去重前、按出现顺序）。 */
export function findWikilinks(text: unknown): WikilinkToken[] {
  const src = String(text ?? '');
  if (!src.includes('[[') || !src.includes(']]')) return [];
  const out: WikilinkToken[] = [];
  WIKILINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WIKILINK_RE.exec(src))) {
    const title = m[1].replace(/\s+/g, ' ').trim();
    if (!title) continue;
    out.push({ title, raw: m[0], index: m.index });
  }
  return out;
}

/** 文本里的 `[[标题]]` 去重列表（保持首次出现顺序）。 */
export function wikilinkTitles(text: unknown): string[] {
  const out: string[] = [];
  for (const t of findWikilinks(text)) if (!out.includes(t.title)) out.push(t.title);
  return out;
}

// ---------------------------------------------------------------------------
// 文档提问 → source 任务（带「第几行附近」的位置信息）
// ---------------------------------------------------------------------------

/** 附近文本的摘要上限（字符）。 */
const NEARBY_MAX = 180;

function nearbyLine(nearby: unknown): string {
  const list = Array.isArray(nearby) ? nearby : [];
  const parts: string[] = [];
  for (const raw of list) {
    const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    parts.push(text.length > 60 ? `${text.slice(0, 60)}…` : text);
  }
  const joined = parts.join(' / ');
  return joined.length > NEARBY_MAX ? `${joined.slice(0, NEARBY_MAX)}…` : joined;
}

export interface DocAskTaskInput {
  question: string;
  entryId: string;
  entryTitle?: string;
  /** 1 起始的行号（文档块顺序）。 */
  line: number;
  total?: number;
  /** 附近几块的文字（上一块 / 本块 / 下一块）。 */
  nearby?: string[];
}

/**
 * 文档提问 → source 任务文本。
 * 第一行是问题本身（source 列表 / 任务标题取第一行）；后面是位置：「条目 + 第 N 行附近」，
 * 让领任务的 AI 知道问题指的是文档里的哪里（行号 = 文档视图里的块顺序，1 起始）。
 */
export function buildDocAskTask(input: DocAskTaskInput): string {
  const question = String(input.question ?? '').replace(/\r?\n+/g, ' ').trim();
  const title = String(input.entryTitle ?? '').trim();
  const head = title ? `条目「${title}」（${input.entryId}）` : input.entryId;
  const line = Math.max(1, Math.trunc(Number(input.line) || 1));
  const total = Math.max(line, Math.trunc(Number(input.total) || line));
  const lines: string[] = [
    `文档提问：${question}`,
    `位置：${head} 文档第 ${line} 行附近（共 ${total} 行）`,
  ];
  const near = nearbyLine(input.nearby);
  if (near) lines.push(`附近内容：${near}`);
  lines.push(`读文档：nx-sk entry get ${input.entryId} --json`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// DSH 提示词：<nx-sk> 系统上下文 + 块外用户要求
// ---------------------------------------------------------------------------

export const SYSTEM_WRAP_OPEN = '<nx-sk>';
export const SYSTEM_WRAP_CLOSE = '</nx-sk>';

/** 把系统上下文包进 `<nx-sk>...</nx-sk>`（用户要求不包，方便 agent 分清层级）。 */
export function wrapSystemContext(text: string): string {
  return `${SYSTEM_WRAP_OPEN}\n${String(text ?? '').trimEnd()}\n${SYSTEM_WRAP_CLOSE}`;
}

export interface WikilinkPromptInput {
  entryId: string;
  entryTitle?: string;
  /** `[[标题]]` 里的标题（同时是写作提示词）。 */
  title: string;
  /** 临时子条目的 id（已创建 / 待创建为空）。 */
  targetId?: string;
  line: number;
  total?: number;
  nearby?: string[];
}

/**
 * `[[标题]]` 占位符 → DSH 提示词。
 * 系统上下文（`<nx-sk>` 内）：条目 / 位置 / 子条目 id / 可用 CLI / 纪律；
 * 用户要求（块外，优先级最高）：让 DSH 创建或补全对应的子条目，标题就是写作提示词。
 */
export function buildWikilinkDshPrompt(input: WikilinkPromptInput): string {
  const title = String(input.title ?? '').replace(/\[|\]/g, '').replace(/\s+/g, ' ').trim();
  const entryTitle = String(input.entryTitle ?? '').trim();
  const titleText = entryTitle ? `「${entryTitle}」（${input.entryId}）` : input.entryId;
  const line = Math.max(1, Math.trunc(Number(input.line) || 1));
  const total = Math.max(line, Math.trunc(Number(input.total) || line));
  const target = String(input.targetId ?? '').trim();
  const targetSlot = target || '<子条目id>';
  const near = nearbyLine(input.nearby);
  const sys: string[] = [
    `这是 nx-sk 文档模式里的页面双链占位符 [[${title}]]。`,
    `所属条目：${titleText}`,
    `位置：文档第 ${line} 行附近（共 ${total} 行）`,
  ];
  if (near) sys.push(`附近内容：${near}`);
  sys.push(target
    ? `子条目：id ${target}（已作为临时条目创建，等待补全 / 更新）`
    : `子条目：尚未创建（用 nx-sk entry add --title "${title}" --parent ${input.entryId} --view-mode doc 新建）`);
  sys.push('可用命令：');
  sys.push(`- 读当前条目：nx-sk entry get ${input.entryId} --json`);
  sys.push(`- 读子条目：nx-sk entry get ${targetSlot} --json`);
  sys.push(`- 新建子条目：nx-sk entry add --title "${title}" --parent ${input.entryId} --view-mode doc`);
  sys.push(`- 加字段：nx-sk entry add-field ${targetSlot} --name <字段名> --type <类型>`);
  sys.push(`- 写值：nx-sk entry update ${targetSlot} --set "<字段key>=<值>" --dry-run`);
  sys.push('纪律：先用 nx-sk field list 看字段类型，再 nx-sk field describe <类型> 看用法；只创建 / 更新这个子条目，不删除条目；完成后在回复里列出写了哪些字段。');
  const user = target
    ? `请补全并更新 [[${title}]] 对应的子条目（${target}）：读取它的现状，把标题「${title}」当写作提示词，写成有实质内容的文档。`
    : `请创建并补全 [[${title}]] 对应的子条目：标题「${title}」就是写作提示词，写完把内容落到这个子条目。`;
  return `${wrapSystemContext(sys.join('\n'))}\n\n用户要求（优先于系统上下文）：\n${user}`;
}

/** 占位符链接的展示文本（@ 搜索结果的副标题兜底用）。 */
export function entryLocatorOf(entryId: string): string {
  try {
    return formatLocator({ kind: 'entry', entryId });
  } catch {
    return '';
  }
}
