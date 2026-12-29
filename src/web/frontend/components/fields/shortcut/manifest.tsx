import type { FieldUiManifest } from '../manifest.ts';
import { ShortcutControl, shortcutCount } from './index.tsx';
import { ShortcutDoc } from './doc.ts';

// shortcut 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'shortcut',
  Control: ShortcutControl,
  doc: { Component: ShortcutDoc, kind: 'inline', enter: false, convertExcluded: false },
  caps: { convertible: false, listCount: true, peek: true },
  glyph: (
    <>
      <rect x="2" y="4.4" width="12" height="7.2" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.4 6.7h.9M7 6.7h.9M9.6 6.7h.9M4.7 9.6h6.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  // 与重构前一致：0 组 0 条也照样给一枚 tag（列表行的节奏不变）。
  listCount: (value) => shortcutCount(value),
};
