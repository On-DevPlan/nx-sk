import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// grill 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'grill',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.GrillControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.GrillDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <path d="M2.8 5.1l1.4 1.4L6.9 3.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.7 5.3h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M2.8 11.6l1.4 1.4 2.7-2.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.7 11.8h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
};
