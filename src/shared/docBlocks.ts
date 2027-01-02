// 文档模式（Notion 式块）的**共享块词汇与投影**（任务 #216）。
//
// 文档视图里每一个块仍是一行结构树 + 一份值（不另造第二套存储）；文档块通过字段定义上的
// `docStyle` 标记自己是什么块：段落 / 标题 / 列表 / 待办 / 引用 / 提示 / 折叠 / 分割线 /
// 代码 / 链接 / 图片 / 附件。`file` 字段承载 image / attachment，`text` 字段承载其余样式。
//
// 本文件只放**零依赖纯函数**（后端与面板共用，不得 import node / react）：
//   · 词汇：哪些 docStyle 合法、各自的人读名称、Enter 之后续什么样式；
//   · 投影：文档块 → markdown 片段（块视图把连续的文档块收拢成一个只读 md 块）；
//     `projectCardNodes` 返回卡片视图要渲染的「节点列表」（含虚拟只读合并块）。
//
// 合并块只读（owner 明确要求）：值始终是原来的字段行，投影只在读侧计算，不落盘。
import type { FieldDef } from './fields/types.ts';
import type { BlockView } from './structureTree.ts';
import { refLocatorsOf } from './docLinks.ts';

/** 文档块的样式集合（顺序 = 类型菜单里的基础块顺序）。 */
export const DOC_STYLES = [
  'p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'toggle', 'quote', 'callout',
  'divider', 'code', 'link', 'ref', 'image', 'attachment',
] as const;

export type DocStyle = (typeof DOC_STYLES)[number];

/** 样式的人读名称（同时用作新建块时的默认字段名）。 */
export const DOC_STYLE_LABELS: Record<DocStyle, string> = {
  p: '文本',
  h1: '标题 1',
  h2: '标题 2',
  h3: '标题 3',
  ul: '无序列表',
  ol: '有序列表',
  todo: '待办',
  toggle: '折叠列表',
  quote: '引用',
  callout: '提示',
  divider: '分割线',
  code: '代码',
  link: '链接',
  ref: '页面链接',
  image: '图片',
  attachment: '附件',
};

/** 媒体类样式：值由 `file` 字段承载（附件 id 数组）。 */
export const DOC_MEDIA_STYLES: ReadonlySet<string> = new Set(['image', 'attachment']);

/**
 * 页面链接样式（任务 #218）：值由 `reference` 字段承载——底层就是资源引用字段
 * （`{ v: 1, refs: ['nx-sk://entry/<id>'] }`），@ 搜索选中一个条目后生成一块。
 */
export const DOC_REF_STYLES: ReadonlySet<string> = new Set(['ref']);

/** 列表类样式：合并成 md 时相邻项用单换行、并连续编号。 */
export const DOC_LIST_STYLES: ReadonlySet<string> = new Set(['ul', 'ol', 'todo']);

/** 可缩进的样式：只有列表 / 待办（与 Notion 一致，段落与标题不参与缩进）。 */
export const DOC_INDENT_STYLES: ReadonlySet<string> = new Set(['ul', 'ol', 'todo']);

/** 缩进上限（0 = 顶格；3 级足够表达常见大纲）。 */
export const DOC_MAX_INDENT = 3;

/** 字段定义上的缩进层级（脏值收口成 0~3 的整数）。 */
export function docIndentOf(def: unknown): number {
  const raw = Number((def as { docIndent?: unknown } | null | undefined)?.docIndent);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(DOC_MAX_INDENT, Math.trunc(raw)));
}

/** 文字类样式：在文档视图里是「单行可编辑块」（一个句子一个块，块内无换行）。 */
export const DOC_TEXT_STYLES: ReadonlySet<string> = new Set([
  'p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'toggle', 'quote', 'callout', 'link',
]);

const STYLE_SET: ReadonlySet<string> = new Set(DOC_STYLES);

export function isDocStyle(value: unknown): value is DocStyle {
  return typeof value === 'string' && STYLE_SET.has(value);
}

/** 字段定义上的文档块样式（没有 / 非法值 → null）。 */
export function docStyleOf(def: unknown): DocStyle | null {
  const raw = (def as { docStyle?: unknown } | null | undefined)?.docStyle;
  return isDocStyle(raw) ? raw : null;
}

/** 待办块是否已勾选（存在字段 spec 的 docChecked）。 */
export function docCheckedOf(def: unknown): boolean {
  return (def as { docChecked?: unknown } | null | undefined)?.docChecked === true;
}

/** 这个字段是不是文档块（参与「文档 → 块视图」的自动合并 / 按块样式渲染）。 */
export function isDocBlockDef(def: unknown): boolean {
  return docStyleOf(def) !== null;
}

/** 样式对应的字段类型：媒体走 file，页面链接走 reference，其余走 text。 */
export function docStyleFieldType(style: DocStyle): 'text' | 'file' | 'reference' {
  if (DOC_MEDIA_STYLES.has(style)) return 'file';
  if (DOC_REF_STYLES.has(style)) return 'reference';
  return 'text';
}

/**
 * Markdown 输入快捷语法（Notion 手感）：在空块里敲 `# ` `- ` `1. ` `[] ` `> ` `---` 等前缀，
 * 就地变成对应块样式。只对「以该前缀开头」的短文本生效，不会误伤正文里的 `- `。
 *
 * 返回 `{ style, text }`（style = 目标样式，text = 去掉前缀后的正文，没内容就是空串）或 null。
 */
export function mdShortcutOf(raw: string): { style: DocStyle; text: string } | null {
  const text = String(raw ?? '');
  if (text === '---') return { style: 'divider', text: '' };
  if (text === '```') return { style: 'code', text: '' };
  if (text === '# ' || text === '## ' || text === '### ') {
    return { style: `h${text.trim().length}` as DocStyle, text: '' };
  }
  if (/^- $/.test(text) || /^\* $/.test(text) || /^\+ $/.test(text)) return { style: 'ul', text: '' };
  if (/^1\. $/.test(text)) return { style: 'ol', text: '' };
  if (/^\[\] $/.test(text) || /^\[ \] $/.test(text)) return { style: 'todo', text: '' };
  if (/^> $/.test(text)) return { style: 'quote', text: '' };
  if (/^! $/.test(text)) return { style: 'callout', text: '' };
  return null;
}

/** 在某个样式的块里按 Enter 续出的下一块样式：列表续同类，标题 / 引用等回到段落。 */
export function docNextStyle(style: DocStyle): DocStyle {
  if (style === 'ul' || style === 'ol' || style === 'todo') return style;
  return 'p';
}

/** 值 → 单行文字（块内不允许换行：读时也把意外混入的换行折成空格）。 */
export function docLineText(value: unknown): string {
  // 页面链接块的 value 是 { v, refs } 对象：不是文字，摘要留空（大纲 / 预览不显示 [object Object]）。
  if (value && typeof value === 'object') return '';
  return String(value ?? '').replace(/\r?\n+/g, ' ').trim();
}

/**
 * 文档块的纯文本 → 可安全嵌进 markdown 的一段。
 *
 * 文档视图里文字块是**字面文本**（不渲染行内 markdown），所以合并成 md 时也要按字面保留：
 * `# 注意` 不该在卡片视图里变成标题、`*重点*` 不该变成斜体、`- 备注` 不该变成列表。
 * 转义在渲染后是不可见的（`\#` 仍显示成 `#`），所以不用担心观感。
 */
export function escapeMdText(text: string): string {
  const escaped = String(text ?? '').replace(/([\\`*_\[\]~])/g, '\\$1');
  // 行首的块级标记（标题 / 列表 / 引用）也要按字面保留。
  const head = escaped.replace(/^(\s*)(#{1,6}\s|[-+]\s|>\s)/, (_m, pad: string, mark: string) => `${pad}\\${mark}`);
  // 有序列表：CommonMark 只允许反斜杠转义 ASCII 标点，`\1` 不是转义（反斜杠会原样留在正文里），
  // 必须转点号 —— `1\. 项` 渲染出来才是字面的 `1. 项`。
  return head.replace(/^(\s*)(\d+)(\.\s)/, (_m, pad: string, digits: string, tail: string) => `${pad}${digits}\\${tail}`);
}

/** 附件 id 列表归一化（数组 / 单值 / 逗号分隔都收）。 */
export function toFileIds(value: unknown): string[] {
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

export type DocFileResolver = (id: string) => { name?: string } | undefined;

/**
 * 单个文档块 → markdown 片段。空内容返回空串（合并时跳过）。
 * 有序列表返回 `1. ` 占位，由 `docBlocksToMarkdown` 连续编号。
 */
export function docBlockMd(def: unknown, value: unknown, resolveFile?: DocFileResolver): string {
  const style = docStyleOf(def);
  if (!style) return '';
  const label = String((def as { label?: unknown } | null | undefined)?.label ?? '');
  if (style === 'divider') return '---';
  // 页面链接块（任务 #218）：reference 字段值 → markdown 链接（卡片合并块里保持可读）。
  if (style === 'ref') {
    const refs = refLocatorsOf(value);
    if (!refs.length) return '';
    return refs.map((r) => `[${r}](${r})`).join('\n');
  }
  if (style === 'image' || style === 'attachment') {
    const ids = toFileIds(value);
    if (!ids.length) return '';
    return ids.map((id) => {
      const name = resolveFile?.(id)?.name || '';
      return style === 'image' ? `![${name}](${id})` : `[${name || id}](${id})`;
    }).join('\n');
  }
  const text = docLineText(value);
  if (!text) return '';
  // 文字块是字面文本：合并成 md 时转义，避免 `# 注意` / `- 备注` / `*重点*` 被当成语法。
  const safe = escapeMdText(text);
  // 缩进不在这里做：子列表要缩进到**父项的内容列**才算嵌套（`- ` 2 列、`1. ` 3 列、
  // `- [ ] ` 6 列），单块函数拿不到父级。统一交给 docBlocksToMarkdown 按缩进栈算。
  switch (style) {
    case 'h1': return `# ${safe}`;
    case 'h2': return `## ${safe}`;
    case 'h3': return `### ${safe}`;
    case 'ul': return `- ${safe}`;
    case 'ol': return `1. ${safe}`;
    case 'todo': return `- [${docCheckedOf(def) ? 'x' : ' '}] ${safe}`;
    case 'quote':
    case 'callout': return `> ${safe}`;
    case 'toggle': return safe;
    case 'code': {
      const body = String(value ?? '').replace(/\r\n/g, '\n');
      const runs = body.match(/`+/g) || [];
      const longest = runs.reduce((n, r) => Math.max(n, r.length), 0);
      const fence = '`'.repeat(Math.max(3, longest + 1));
      return `${fence}\n${body}\n${fence}`;
    }
    case 'link': {
      const title = escapeMdText(label && label !== DOC_STYLE_LABELS.link ? label : text);
      return `[${title}](${text})`;
    }
    // 段落与未知样式也必须走转义：漏了 case 'p' 时纯文本 `# 注意` 会落到 default 返回原文，
    // 卡片合并块里就被当成标题渲染（评审第二轮实测：p 块 h1 计数 1）。
    default: return safe;
  }
}

export interface DocBlockLike {
  def: unknown;
  value: unknown;
}

/**
 * 一串连续文档块 → 一段 markdown（块视图的只读合并块读这一份）。
 * 列表类相邻用单换行并连续编号；其余块之间空一行。
 */
export function docBlocksToMarkdown(blocks: ReadonlyArray<DocBlockLike>, resolveFile?: DocFileResolver): string {
  const chunks: Array<{ style: DocStyle; text: string }> = [];
  // 有序列表编号按**缩进层级**各自计数：1 级 `1.`，缩进一级重新从 `1.` 开始（与 md 嵌套列表一致）。
  const ordByIndent: number[] = [];
  const resetFrom = (level: number) => { for (let i = level; i < ordByIndent.length; i += 1) ordByIndent[i] = 0; };
  // 缩进栈：indentAt[level] = 这一层应缩进的列数 = 父项**内容列**（CommonMark 的嵌套判据）。
  // 内容列 = 父项缩进 + 父项 marker 宽度，而 marker 宽度只能按实际压进去的那行算：
  //   · ul / todo —— `- ` 宽 2（待办的 `[ ] ` 是段落正文，GFM 事后翻成勾选框，不算 marker）；
  //   · ol —— `1. ` 宽 3，但第 10 项起 `10. ` 宽 4，所以必须看序号的位数。
  // 写死 2 时 ol 子项变平表；写死 6 时 todo 子项变字面 `- [ ] 子`；固定 3 时长 ol 又从第 10 项起出错。
  const indentAt: number[] = [0];
  const padAt = (level: number): string => {
    for (let i = 1; i <= level; i += 1) {
      if (indentAt[i] === undefined) indentAt[i] = (indentAt[i - 1] ?? 0) + 2;
    }
    return ' '.repeat(indentAt[level] || 0);
  };
  for (const blk of blocks) {
    const style = docStyleOf(blk.def);
    if (!style) continue;
    const text = docBlockMd(blk.def, blk.value, resolveFile);
    // 空块在 md 里不产出任何行：它既不占号，也不该打断列表（否则 `ol / 空p / ol` 会算成 1,1
    // 而渲染成 1,2）。
    if (!text) continue;
    if (DOC_LIST_STYLES.has(style)) {
      const level = docIndentOf(blk.def);
      const pad = padAt(level);
      if (style === 'ol') {
        ordByIndent[level] = (ordByIndent[level] || 0) + 1;
        resetFrom(level + 1);
        const num = ordByIndent[level];
        // 下一层的起点 = 本层缩进 + `N. ` 的实际宽度。
        indentAt[level + 1] = pad.length + String(num).length + 2;
        chunks.push({ style, text: `${pad}${num}. ${text.replace(/^1\. /, '')}` });
      } else {
        // 非 ol 的列表只重置**自己这一层及更深**的计数：`1. 甲 / 子(ul 缩进) / 1. 丙` 在 md 里
        // 仍是同一个 <ol>（丙渲染成 2），从 0 重置会让文档视图标 1、卡片显示 2（评审实测分叉）。
        resetFrom(level);
        indentAt[level + 1] = pad.length + 2;
        chunks.push({ style, text: `${pad}${text}` });
      }
    } else {
      resetFrom(0);
      indentAt.length = 1;
      indentAt[0] = 0;
      chunks.push({ style, text });
    }
  }
  if (!chunks.length) return '';
  let out = chunks[0].text;
  for (let i = 1; i < chunks.length; i += 1) {
    const prev = chunks[i - 1].style;
    const cur = chunks[i].style;
    const tight = DOC_LIST_STYLES.has(prev) && DOC_LIST_STYLES.has(cur);
    out += (tight ? '\n' : '\n\n') + chunks[i].text;
  }
  return out;
}


export interface ParsedPasteBlock {
  style: DocStyle;
  text: string;
  checked?: boolean;
  /** 列表缩进层级（0~3）：从行首空格折算，从 Notion / README 粘嵌套列表时保留结构。 */
  indent?: number;
}

/**
 * 多行纯文本粘贴 → 文档块列表：按行首 markdown 前缀识别块样式
 * （`# ` 标题、`- ` 无序、`1. ` 有序、`- [x] ` 待办、`> ` 引用、`---` 分割线、``` 围栏代码）。
 * 未识别前缀的行用 fallbackStyle；空行跳过；非 code 块只保留单行（块内无换行）。
 */
export function parsePastedBlocks(text: string, fallbackStyle: DocStyle = 'p'): ParsedPasteBlock[] {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  // 缩进单位 = 这段文本里**最小的正缩进**：手写 md 常见 2 空格、从渲染后的网页复制常见 4 空格，
  // 写死 2 会让 4 空格的文本一次跳两级（评审第三轮 P2-4）。一行都不缩进时退回 2（没有可比对象）。
  const leadOf = (line: string): number => (/^[ \t]*/.exec(line)?.[0].length) || 0;
  const positive = lines.map(leadOf).filter((n) => n > 0);
  const unit = positive.length ? Math.min(...positive) : 2;
  const out: ParsedPasteBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // 行首缩进 → 列表层级（按 unit 折算，收口 0~3）：缩进的行不再落到 fallback 变成字面段落。
    const lead = leadOf(line);
    const indent = Math.min(DOC_MAX_INDENT, Math.floor(lead / unit));
    const bare = line.slice(lead);
    const withIndent = (blk: ParsedPasteBlock): ParsedPasteBlock => (indent > 0 ? { ...blk, indent } : blk);
    if (/^```[\w-]*\s*$/.test(line.trim())) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) { body.push(lines[i]); i += 1; }
      if (i < lines.length) i += 1;
      out.push({ style: 'code', text: body.join('\n') });
      continue;
    }
    if (/^\s*-{3,}\s*$/.test(line)) { out.push({ style: 'divider', text: '' }); i += 1; continue; }
    if (!line.trim()) { i += 1; continue; }
    let m = /^(#{1,3})\s+(.*)$/.exec(bare);
    if (m) { out.push({ style: `h${m[1].length}` as DocStyle, text: m[2] }); i += 1; continue; }
    m = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(bare);
    if (m) { out.push(withIndent({ style: 'todo', text: m[2], checked: m[1].toLowerCase() === 'x' })); i += 1; continue; }
    m = /^[-*+]\s+(.*)$/.exec(bare);
    if (m) { out.push(withIndent({ style: 'ul', text: m[1] })); i += 1; continue; }
    m = /^\d+[.)]\s+(.*)$/.exec(bare);
    if (m) { out.push(withIndent({ style: 'ol', text: m[1] })); i += 1; continue; }
    m = /^>\s?(.*)$/.exec(bare);
    if (m) { out.push({ style: 'quote', text: m[1] }); i += 1; continue; }
    out.push({ style: fallbackStyle, text: line.replace(/\r?\n+/g, ' ') });
    i += 1;
  }
  return out;
}

/** 虚拟合并块的 key 前缀（不是真实字段 key，只在卡片视图的读投影里出现）。 */
export const DOC_MERGE_PREFIX = '__docmerge__:';

export function isDocMergeNode(node: { props?: Record<string, unknown> } | null | undefined): boolean {
  return node?.props?.docMerge === true;
}

/**
 * 卡片视图投影：把连续的同父文档块收拢成一个虚拟只读 md 块，遇到其他字段（特殊字段 /
 * 普通字段 / 容器）就切开；容器内部递归做同样的事。
 *
 * 返回的仍是扁平的 BlockView[]（容器与它的孩子都在里面，沿用 BlockBoard 按 parent 编组的约定）。
 * 虚拟块 key = `__docmerge__:<首块 key>`，props 带 `{ docMerge: true, markdown, sourceKeys }`。
 */
export function projectCardNodes(
  structure: readonly BlockView[],
  fieldDefs: readonly FieldDef[],
  values: Record<string, unknown>,
  resolveFile?: DocFileResolver,
): BlockView[] {
  const defByKey = new Map(fieldDefs.map((f) => [String(f.key), f]));
  const kids = new Map<string | null, BlockView[]>();
  for (const n of structure) {
    const list = kids.get(n.parent ?? null) || [];
    list.push(n);
    kids.set(n.parent ?? null, list);
  }
  for (const list of kids.values()) list.sort((a, b) => a.sort - b.sort);
  const out: BlockView[] = [];
  const walk = (parent: string | null) => {
    let run: BlockView[] = [];
    const flush = () => {
      if (!run.length) return;
      const first = run[0];
      const markdown = docBlocksToMarkdown(
        run.map((n) => ({ def: defByKey.get(n.key), value: values[n.key] })),
        resolveFile,
      );
      if (!markdown.trim()) { run = []; return; }
      out.push({
        ...first,
        key: `${DOC_MERGE_PREFIX}${first.key}`,
        label: '文档片段',
        comments: [],
        props: { docMerge: true, markdown, sourceKeys: run.map((n) => n.key) },
      });
      run = [];
    };
    for (const node of kids.get(parent) || []) {
      if (node.kind === 'field' && isDocBlockDef(defByKey.get(node.key))) {
        run.push(node);
        continue;
      }
      flush();
      out.push(node);
      if (node.kind === 'container') walk(node.key);
    }
    flush();
  };
  walk(null);
  return out;
}

/**
 * 文档视图里有序列表的序号（按拍平顺序，连续 ol 块 1、2、3…，被别的块打断后重新从 1 开始）。
 * 口径与 `docBlocksToMarkdown` 对齐：空 ol 块不占号（合并成 md 时它也不输出）。
 */
export function docOrderedNumbers(
  structure: readonly BlockView[],
  fieldDefs: readonly FieldDef[],
  values: Record<string, unknown> = {},
): Map<string, number> {
  const defByKey = new Map(fieldDefs.map((f) => [String(f.key), f]));
  const out = new Map<string, number>();
  // 与 docBlocksToMarkdown 同一口径：每级缩进各自从 1 开始编号。
  const ordByIndent: number[] = [];
  const resetFrom = (level: number) => { for (let i = level; i < ordByIndent.length; i += 1) ordByIndent[i] = 0; };
  for (const node of structure) {
    if (node.kind !== 'field') { resetFrom(0); continue; }
    const def = defByKey.get(node.key);
    const style = docStyleOf(def);
    // 非文档字段（quick / table / md …）：卡片投影在这里切开 run，是**硬边界**——不看空不空。
    // 之前用 docLineText 判空、先 continue，空 quick / 空 table 就漏掉了这个断点，
    // 卡片把乙渲染成 1、文档视图标 2（评审第三轮复审实测）。
    if (!style) { resetFrom(0); continue; }
    // 判空必须与 docBlocksToMarkdown 用**同一个函数**：docBlockMd 产物为空才算空块。
    // 只看 docLineText(value) 会把分割线误判成空块（它 value 为空、但 md 是 `---`），
    // md 侧照常产出 chunk 并 reset，两边编号就分叉。
    if (!docBlockMd(def, values[node.key])) continue;
    if (style === 'ol') {
      const level = docIndentOf(def);
      ordByIndent[level] = (ordByIndent[level] || 0) + 1;
      resetFrom(level + 1);
      out.set(node.key, ordByIndent[level]);
    } else if (style && DOC_LIST_STYLES.has(style)) {
      // 子列表（缩进更深的 ul / todo）不影响父级 ol 的连续编号。
      resetFrom(docIndentOf(def));
    } else {
      resetFrom(0);
    }
  }
  return out;
}
