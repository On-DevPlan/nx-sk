import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// date 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'date',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.DateControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.DateDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <rect x="2.5" y="3.6" width="11" height="9.9" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.5 6.6h11M5.6 2.3v2.5M10.4 2.3v2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="8" cy="9.7" r="1" fill="currentColor" />
    </>
  ),
};
