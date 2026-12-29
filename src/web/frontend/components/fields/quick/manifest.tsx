import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// quick 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'quick',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.QuickControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.QuickDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <path d="M9.2 2.3L4.3 8.9h3.1l-.6 4.8 5-6.7H8.6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
  ),
};
