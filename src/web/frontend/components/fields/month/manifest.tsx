import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// month 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'month',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.MonthControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.MonthDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <rect x="2.5" y="3.6" width="11" height="9.9" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.5 6.6h11M5.6 2.3v2.5M10.4 2.3v2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M5.2 9.2h1.6M8 9.2h1.6M10.8 9.2h.2M5.2 11.4h1.6M8 11.4h1.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
};
