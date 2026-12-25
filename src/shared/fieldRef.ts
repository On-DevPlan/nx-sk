// 「把一个字段交给 AI / 终端」的**唯一定位文本**（任务 #139）。
//
// 用户的痛点：「现在对于 source 和 dbdesign 的定位还是感觉很卡手」——字段在面板里看得见，
// 但要把它交给 agent，得自己拼条目 id、字段 key、再猜这个类型该用哪条读命令。
// 所以每个字段的块头「⋯」都有同一个动作：复制这段文本，粘给 AI 就能一次命中。
//
// 文本只做三件事：
//   ① 稳定定位符 `nx-sk://field/<条目id>/<key>`（语法唯一来源：./locator.ts）；
//   ② **读条目**的命令（`entry get`）；
//   ③ **读这个字段**的命令——按类型给最合适的那条（dbdesign / source / table 有专用读口，
//      其余走通用的 `resource resolve`）。类型表是 `Record<FieldType, …>`：
//      加一种字段类型时这里必须补一行，漏了由 `tsc -b` 拦住。
//
// 可选附加：当前值的原文 JSON（偏好 `fieldCopyIncludeJson`，默认关）。
// 密文字段**永不**附带原文，也**不**给 `--reveal` 命令——复制到剪贴板的内容可能被
// 贴进聊天窗口/日志，自动带上明文等于替用户泄露凭据（要看原文时人自己加 --reveal）。
//
// 本文件零依赖（浏览器与 CLI 共用）：只做字符串拼接，不做 IO。
import { formatLocator } from './locator.ts';
import { FIELD_TYPE_LABELS, canonicalFieldType } from './fields/types.ts';
import type { FieldType } from './fields/types.ts';

/** 拼一段定位文本需要的上下文（都来自面板手里的 def / 条目 / 草稿）。 */
export interface FieldRefContext {
  entryId: string;
  entryTitle?: string;
  /** 字段 key（`f_…` 哈希）。命令与定位符都用它——名称可能重名。 */
  key: string;
  label?: string;
  /** 字段类型（历史脏值经 canonicalFieldType 收口）。 */
  type?: string;
  /** 字段定义标了 sensitive / 类型是 secret：命令与附加 JSON 都走安全口径。 */
  sensitive?: boolean;
}

/** 附加 JSON 的上限：定位文本是「短消息」，一份失控的大表格不该把剪贴板撑爆。 */
export const FIELD_REF_JSON_MAX = 20_000;

/** 一种类型的「读字段」命令；null = 走通用定位符解析。 */
type GetCommandBuilder = (ctx: FieldRefContext) => string;

/**
 * 类型 → 专用读命令。
 *
 * 只登记**比通用解析读得更好**的那几种：
 *   · dbdesign —— `dbdesign get` 给的是「图 + 问题 + 评论」，resolve 只给原始 JSON；
 *   · source   —— `source get` 给的是「袋里有什么 + 附件在哪」，并标出命令条目状态；
 *   · table    —— `entry table` 现算公式列与统计行，resolve 给的是没算过的原始文档。
 * 其余类型（含 quick / grill / artifact / shortcut）用 `resource resolve` 就够，
 * 不为它们发明第二套读口。
 */
const FIELD_GET_COMMANDS: Record<FieldType, GetCommandBuilder | null> = {
  text: null,
  textarea: null,
  number: null,
  date: null,
  month: null,
  bool: null,
  select: null,
  tags: null,
  entrylist: null,
  table: (c) => `nx-sk entry table ${c.entryId} --field ${c.key} --json`,
  source: (c) => `nx-sk source get ${c.entryId} --json`,
  shortcut: null,
  secret: null,
  file: null,
  md: null,
  reference: null,
  grill: null,
  artifact: null,
  quick: null,
  dbdesign: (c) => `nx-sk dbdesign get --entry ${c.entryId} --field ${c.key} --json`,
  mindmap: (c) => `nx-sk mindmap get --entry ${c.entryId} --field ${c.key} --json`,
  // visualize 没有专用读口：片段整份存在字段值里，通用 resolve 读得出来。
  visualize: null,
  'svg-hub': (c) => `nx-sk svg-hub get --entry ${c.entryId} --field ${c.key} --json`,
  'html-hub': (c) => `nx-sk html-hub get --entry ${c.entryId} --field ${c.key} --json`,
};

/** 通用读字段命令：解析定位符（字段值默认打码；密文字段不自动加 --reveal）。 */
function resolveCommand(locator: string): string {
  return `nx-sk resource resolve ${locator} --json`;
}

/** 安全取定位符：脏 id（含 `/`、空白）时返回空串，不抛——复制动作不该把面板弄崩。 */
export function fieldLocator(ctx: FieldRefContext): string {
  try {
    return formatLocator({ kind: 'field', entryId: ctx.entryId, key: ctx.key });
  } catch {
    return '';
  }
}

/**
 * 「读这个字段」的命令（一行）。
 * 密文字段一律走通用解析（专用读口可能直接打印明文，如 `source get`）。
 */
export function fieldGetCommand(ctx: FieldRefContext): string {
  const locator = fieldLocator(ctx);
  if (!ctx.sensitive) {
    const type = canonicalFieldType(ctx.type);
    const build = FIELD_GET_COMMANDS[type];
    if (build) return build(ctx);
  }
  return resolveCommand(locator || `nx-sk://field/${ctx.entryId}/${ctx.key}`);
}

/** 值 → 附加 JSON 文本；超长截断并注明。对象走稳定缩进，字符串原样给 JSON 字面量。 */
function jsonBlock(value: unknown): string {
  let text: string;
  try {
    text = typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value, null, 2);
  } catch {
    return '（值无法序列化成 JSON）';
  }
  if (text === undefined) return '（空）';
  if (text.length > FIELD_REF_JSON_MAX) {
    return `${text.slice(0, FIELD_REF_JSON_MAX)}\n…（已截断，原长 ${text.length} 字符）`;
  }
  return text;
}

export interface FieldRefOptions {
  /** 当前值（草稿优先）。给了才会在 includeJson 打开时附上。 */
  value?: unknown;
  /** 偏好：是否附带当前值的原文 JSON（默认关）。 */
  includeJson?: boolean;
  /** 这个值来自还没保存的草稿——给 AI 一句提醒，免得它读到库里旧值以为没生效。 */
  unsaved?: boolean;
}

/**
 * 骨架前半段：抬头 + 条目 + 定位符 + 读条目 / 读字段命令（+ 密文提醒）。
 *
 * 「定位复制」（本文件）与「业务场景复制」（./fieldScenario.ts 的模板方法）共用这一份——
 * 两份文本的定位口径只能有一处。`head` 决定抬头写「字段」还是「字段业务场景」；
 * `getCommand` 给定时覆盖「读字段」那一行（业务场景里由字段类型自己返回的定位字符串）。
 */
export function fieldRefHeadLines(ctx: FieldRefContext, head = '字段', getCommand?: string): string[] {
  const type = canonicalFieldType(ctx.type);
  const label = String(ctx.label ?? '').trim() || ctx.key;
  const entryTitle = String(ctx.entryTitle ?? '').trim();
  const entryText = entryTitle ? `${entryTitle}（${ctx.entryId}）` : ctx.entryId;
  const typeText = FIELD_TYPE_LABELS[type] ? `${FIELD_TYPE_LABELS[type]} · ${type}` : String(ctx.type || 'text');

  const lines: string[] = [];
  lines.push(`nx-sk ${head}「${label}」（${typeText}）`);
  lines.push(`条目：${entryText}`);
  const locator = fieldLocator(ctx);
  if (locator) lines.push(`定位符：${locator}`);
  lines.push('');
  lines.push(`读条目：nx-sk entry get ${ctx.entryId} --json`);
  lines.push(`读字段：${getCommand || fieldGetCommand(ctx)}`);
  if (ctx.sensitive) {
    lines.push('（密文字段：命令默认打码；要原文自己加 --reveal，别把明文贴进聊天窗口）');
  }
  return lines;
}

/** 骨架后半段：按偏好附带当前值的原文 JSON（密文字段永远不附带）。 */
export function fieldRefJsonLines(ctx: FieldRefContext, opts: FieldRefOptions = {}): string[] {
  if (!opts.includeJson) return [];
  const lines: string[] = [''];
  if (ctx.sensitive) {
    lines.push('当前值：密文字段，不附带原文 JSON（要看就自己跑上面那条命令加 --reveal）。');
  } else {
    lines.push(`当前值（JSON${opts.unsaved ? '，草稿尚未保存' : ''}）：`);
    lines.push('```json');
    lines.push(jsonBlock(opts.value));
    lines.push('```');
  }
  return lines;
}

/**
 * 字段 → 可直接粘给 AI 的定位文本（定位复制）。
 *
 * 刻意写成「人读的一行头 + 两条命令」，而不是只给命令：用户可能把它发给不能跑命令的模型，
 * 那时条目 / 字段 / 定位符仍然是完整上下文。
 */
export function fieldRefText(ctx: FieldRefContext, opts: FieldRefOptions = {}): string {
  return [...fieldRefHeadLines(ctx), ...fieldRefJsonLines(ctx, opts)].join('\n');
}
