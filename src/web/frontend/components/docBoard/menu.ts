// 文档视图块菜单的数据模型（任务 #216）：Notion 式斜杠菜单 / 块「+」「转换」「Turn into」共用一份。
//
// 两类条目：
//   · kind='style' —— 文档块样式（文本 / 标题 1-3 / 列表 / 待办 / 折叠 / 引用 / 提示 /
//     分割线 / 代码 / 链接 / 图片 / 附件），落盘为字段 spec 的 docStyle；
//   · kind='field' —— 真正的字段类型（快捷 / 表格 / 图文 / 日期…），新建或转换空块时用。
//
// 分组与右侧快捷键提示参照 Notion 斜杠菜单（用户给的参考图：Basic blocks / Media 两组）。
import { DOC_STYLES, DOC_STYLE_LABELS, type DocStyle } from '../../../../shared/docBlocks.ts';

export type DocMenuGroup = '基础块' | '媒体与链接' | '字段';

export interface DocMenuItem {
  /** 稳定 key：style:<docStyle> / field:<type>。 */
  key: string;
  kind: 'style' | 'field';
  label: string;
  group: DocMenuGroup;
  /** 左侧文字字形（块样式用；字段用 FIELD_GLYPHS 的 SVG）。 */
  glyph?: string;
  /** 右侧灰色快捷键提示（# / - / 1. …）。 */
  hint?: string;
  /** 中英文关键词（过滤用）。 */
  keywords: string;
  style?: DocStyle;
  type?: string;
}

const STYLE_META: Record<DocStyle, { glyph: string; hint?: string; keywords: string }> = {
  p: { glyph: 'T', keywords: 'text paragraph p 文本 正文 段落' },
  h1: { glyph: 'H1', hint: '#', keywords: 'heading 1 h1 标题 一级标题' },
  h2: { glyph: 'H2', hint: '##', keywords: 'heading 2 h2 标题 二级标题' },
  h3: { glyph: 'H3', hint: '###', keywords: 'heading 3 h3 标题 三级标题' },
  ul: { glyph: '-', hint: '-', keywords: 'bullet list ul 无序列表 项目符号 列表' },
  ol: { glyph: '1.', hint: '1.', keywords: 'numbered ordered list ol 有序列表 编号 列表' },
  todo: { glyph: '[ ]', hint: '[]', keywords: 'todo task check 待办 任务 清单 复选' },
  toggle: { glyph: '>', hint: '>', keywords: 'toggle 折叠列表 折叠 可折叠' },
  quote: { glyph: '"', hint: '"', keywords: 'quote blockquote 引用 引用块' },
  callout: { glyph: '!', hint: '!', keywords: 'callout 提示 提示块 高亮 注意' },
  divider: { glyph: '---', hint: '---', keywords: 'divider hr 分割线 分隔线 横线' },
  code: { glyph: '{}', hint: '```', keywords: 'code block 代码 代码块 围栏' },
  link: { glyph: '@', hint: '@', keywords: 'link url 链接 网址' },
  ref: { glyph: '@', keywords: 'page link reference mention 页面链接 引用 互链 @' },
  image: { glyph: 'img', keywords: 'image picture photo 图片 图像 照片' },
  attachment: { glyph: 'file', keywords: 'attachment file 附件 文件' },
};

/** 固定顺序（基础块 → 媒体与链接）。 */
const STYLE_ORDER: DocStyle[] = [
  'p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'toggle', 'quote', 'callout', 'divider', 'code',
  'link', 'ref', 'image', 'attachment',
];

export function docStyleMenuItem(style: DocStyle): DocMenuItem {
  const meta = STYLE_META[style];
  return {
    key: `style:${style}`,
    kind: 'style',
    label: DOC_STYLE_LABELS[style],
    group: style === 'image' || style === 'attachment' || style === 'link' || style === 'ref' ? '媒体与链接' : '基础块',
    glyph: meta.glyph,
    hint: meta.hint,
    keywords: `${meta.keywords} ${style} ${DOC_STYLE_LABELS[style]}`,
    style,
  };
}

export function docStyleMenuItems(): DocMenuItem[] {
  const known = new Set<string>(STYLE_ORDER);
  const order = [...STYLE_ORDER, ...DOC_STYLES.filter((s) => !known.has(s))];
  return order.map(docStyleMenuItem);
}

export function docFieldMenuItem(type: string, label: string, keywords = ''): DocMenuItem {
  return {
    key: `field:${type}`,
    kind: 'field',
    label,
    group: '字段',
    keywords: `${type} ${label} ${keywords} 字段`,
    type,
  };
}

/** 菜单过滤：label / key / keywords 任一命中（大小写不敏感）。 */
export function filterDocMenu(items: DocMenuItem[], query: string): DocMenuItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((it) => `${it.label} ${it.key} ${it.keywords}`.toLowerCase().includes(q));
}
