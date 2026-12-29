import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// select 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'select',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.SelectControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.SelectDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <rect x="2.5" y="4.2" width="11" height="7.6" rx="1.8" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8.7 6.9L10 8.2l1.3-1.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 8.2h1.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
};
