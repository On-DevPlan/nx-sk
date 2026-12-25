// 字段类型的 SVG 字形渲染器（任务 #156：列表优先用图标表达，不要清一色文字）。
//
// 字形数据本身属于「这个字段怎么显示」的类型知识，住在各类型的 UI manifest
// （components/fields/<type>/manifest.tsx 的 glyph），由 components/fields 机械聚合成
// FIELD_GLYPHS；本文件只负责尺寸三档 token、SVG 外壳与脏类型兜底。
// 三条纪律与动作图标一致：
//   1. 一个类型一个字形（Record<FieldType, …> 编译期兜底：加类型不补图标就 tsc 报错）；
//   2. 尺寸只走三档 token（--icon-sm/md/lg），组件里不写像素；
//   3. 单色线性（currentColor，strokeWidth 1.2–1.5，viewBox 16），状态色由外层给。
import { canonicalFieldType } from '../../../../../shared/fields/types.ts';
import { FIELD_GLYPHS } from '../../../components/fields/index.ts';

export type FieldGlyphSize = 'sm' | 'md' | 'lg';

/** 尺寸三档 → token 变量（与动作图标同一份定义，改 metrics.css 全站生效）。 */
const SIZES: Record<FieldGlyphSize, string> = {
  sm: 'var(--icon-sm)',
  md: 'var(--icon-md)',
  lg: 'var(--icon-lg)',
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
  const glyph = FIELD_GLYPHS[canonicalFieldType(type)] ?? FIELD_GLYPHS.text;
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