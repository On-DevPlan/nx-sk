// 字段类型的 SVG 字形（任务 #156：列表优先用图标表达，不要清一色文字）。
//
// 为什么单独一个目录：`asset/icon/index.tsx` 收的是**动作**图标（加 / 删 / 复制…），
// 这里收的是**字段类型**字形——两类图标各自一张登记表，互不挤占名字空间；
// 全站 SVG 仍然只住在 `asset/icon/` 下面，没有散落在组件里的内联 `<svg>`。
//
// 三条纪律与动作图标一致：
//   1. 一个类型一个字形（`Record<FieldType, …>` 编译期兜底：加类型不补图标就 tsc 报错）；
//   2. 尺寸只走三档 token（--icon-sm/md/lg），组件里不写像素；
//   3. 单色线性（currentColor，strokeWidth 1.2–1.5，viewBox 16），状态色由外层给。
import type { ReactNode } from 'react';
import type { FieldType } from '../../../../../shared/fields/types.ts';
import { canonicalFieldType } from '../../../../../shared/fields/types.ts';

export type FieldGlyphSize = 'sm' | 'md' | 'lg';

/** 尺寸三档 → token 变量（与动作图标同一份定义，改 metrics.css 全站生效）。 */
const SIZES: Record<FieldGlyphSize, string> = {
  sm: 'var(--icon-sm)',
  md: 'var(--icon-md)',
  lg: 'var(--icon-lg)',
};

/** 类型 → 字形。顺序跟 `FIELD_TYPES` 一致，方便对照。 */
const GLYPHS: Record<FieldType, ReactNode> = {
  // 单行文本：一个 T
  text: <path d="M3.6 3.6h8.8M8 3.6v8.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />,
  // 多行文本：三行字
  textarea: (
    <path d="M2.6 4h10.8M2.6 8h10.8M2.6 12h6.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  ),
  // 数字：井号
  number: (
    <path d="M6.2 2.8L5.1 13.2M10.9 2.8L9.8 13.2M3 6h10.4M2.6 10h10.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
  // 日期：日历 + 一个选中日
  date: (
    <>
      <rect x="2.5" y="3.6" width="11" height="9.9" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.5 6.6h11M5.6 2.3v2.5M10.4 2.3v2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="8" cy="9.7" r="1" fill="currentColor" />
    </>
  ),
  // 月份：日历 + 一排日子（没有单独选中）
  month: (
    <>
      <rect x="2.5" y="3.6" width="11" height="9.9" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.5 6.6h11M5.6 2.3v2.5M10.4 2.3v2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M5.2 9.2h1.6M8 9.2h1.6M10.8 9.2h.2M5.2 11.4h1.6M8 11.4h1.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  // 是/否：勾选框
  bool: (
    <>
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.2 8.2l2 2 3.7-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // 单选：下拉框 + 尖角
  select: (
    <>
      <rect x="2.5" y="4.2" width="11" height="7.6" rx="1.8" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8.7 6.9L10 8.2l1.3-1.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 8.2h1.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // 多值标签：吊牌 + 穿孔
  tags: (
    <>
      <path d="M7.7 2.6H3.5a.9.9 0 0 0-.9.9v4.2l5.9 5.9 4.7-4.7-5.5-6.3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="5.7" cy="5.7" r=".95" fill="currentColor" />
    </>
  ),
  // 结构清单：三行「小格 + 内容」
  entrylist: (
    <>
      <rect x="2.3" y="3" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 4.2h7.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="2.3" y="6.8" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 8h7.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="2.3" y="10.6" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 11.8h4.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // 表格：带表头与列线的网格
  table: (
    <>
      <rect x="2.4" y="3" width="11.2" height="10" rx="1.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.4 6.2h11.2M2.4 9.6h11.2M6.3 6.2V13M9.7 6.2V13" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
  // 原始资料：收件托盘
  source: (
    <>
      <path d="M2.4 9.2l1.9-5.3a1.2 1.2 0 0 1 1.1-.8h5.2a1.2 1.2 0 0 1 1.1.8l1.9 5.3v2.7a1.2 1.2 0 0 1-1.2 1.2H3.6a1.2 1.2 0 0 1-1.2-1.2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M2.4 9.2h3.2l.8 1.6h3.2l.8-1.6h3.2" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  // 密文：锁
  secret: (
    <>
      <rect x="3.5" y="7" width="9" height="6.4" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.7 7V5.5a2.3 2.3 0 0 1 4.6 0V7" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="8" cy="10.1" r=".9" fill="currentColor" />
    </>
  ),
  // 附件：折角文件
  file: (
    <>
      <path d="M4.1 2.6h4.6L12 5.9v7.5a1 1 0 0 1-1 1H4.1a1 1 0 0 1-1-1V3.6a1 1 0 0 1 1-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8.7 2.6v3.3H12" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  // 图文：画框里一幅图 + 一行说明
  md: (
    <>
      <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="5.6" cy="6" r=".95" fill="currentColor" />
      <path d="M3.6 10.2l2.6-2.8 2.1 2.2 1.7-1.6 2 1.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M3.8 12.1h8.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </>
  ),
  // 快捷键：键盘
  shortcut: (
    <>
      <rect x="2" y="4.4" width="12" height="7.2" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.4 6.7h.9M7 6.7h.9M9.6 6.7h.9M4.7 9.6h6.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // 资源引用：链接
  reference: (
    <>
      <path d="M6.7 9.3a2.5 2.5 0 0 0 3.6 0l1.9-1.9a2.5 2.5 0 0 0-3.6-3.6l-1 1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M9.3 6.7a2.5 2.5 0 0 0-3.6 0L3.8 8.6a2.5 2.5 0 0 0 3.6 3.6l1-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // 对齐确认单：两条「勾 + 条目」
  grill: (
    <>
      <path d="M2.8 5.1l1.4 1.4L6.9 3.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.7 5.3h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M2.8 11.6l1.4 1.4 2.7-2.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.7 11.8h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // AI Artifact：一大一小两颗星
  artifact: (
    <>
      <path d="M6.6 2.6l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M11.7 9.1l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </>
  ),
  // 快速响应：闪电
  quick: (
    <path d="M9.2 2.3L4.3 8.9h3.1l-.6 4.8 5-6.7H8.6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
  ),
  // 数据库设计：库体
  dbdesign: (
    <>
      <ellipse cx="8" cy="4.3" rx="4.6" ry="1.9" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.4 4.3v7.3c0 1 2.1 1.9 4.6 1.9s4.6-.9 4.6-1.9V4.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.4 8c0 1 2.1 1.9 4.6 1.9S12.6 9 12.6 8" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
  // 思维导图：中心节点 + 三个分支
  mindmap: (
    <>
      <rect x="6.1" y="6.4" width="3.8" height="3.2" rx=".9" stroke="currentColor" strokeWidth="1.2" />
      <rect x="1.8" y="2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="10.8" y="2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="1.8" y="11.2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 4.8v2.2h2.6M12.5 4.8v2.2H9.9M3.5 11.2V9h2.6" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
  // 可视化卡片：菱形里一点（沙箱里的一块图形）
  visualize: (
    <>
      <path d="M8 2.3l5.7 5.7L8 13.7 2.3 8z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="1.4" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
  // SVG 演示库：画框 + 曲线（一枚还没定稿的图形）
  'svg-hub': (
    <>
      <rect x="2.4" y="2.6" width="11.2" height="10.8" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 10.4l2.2-2.7 1.8 2 1.6-1.7 2 2.2" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="10" cy="5.7" r=".95" fill="currentColor" />
    </>
  ),
  // HTML 原型库：尖括号与斜杠
  'html-hub': (
    <>
      <path d="M5.3 4.4L2.7 8l2.6 3.6M10.7 4.4L13.3 8l-2.6 3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.1 3.4L6.9 12.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
};

/**
 * 字段类型的字形。脏类型（历史数据里的未知 type）退回「文本」字形——
 * 与 `controlOf()` 兜底到 TextControl 同一口径，面板不会因为一个坏类型画不出图标。
 */
export function FieldTypeIcon({ type, size = 'md', className }: {
  type: string;
  size?: FieldGlyphSize;
  className?: string;
}) {
  const box = SIZES[size];
  const glyph = GLYPHS[canonicalFieldType(type)] ?? GLYPHS.text;
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      style={{ width: box, height: box }}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {glyph}
    </svg>
  );
}
