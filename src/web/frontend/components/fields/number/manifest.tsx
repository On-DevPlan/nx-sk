import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// number 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'number',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.NumberControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.NumberDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <path d="M6.2 2.8L5.1 13.2M10.9 2.8L9.8 13.2M3 6h10.4M2.6 10h10.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
};
