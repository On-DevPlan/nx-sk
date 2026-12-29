import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// entrylist 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'entrylist',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.EntryListControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.EntryListDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false },
  glyph: (
    <>
      <rect x="2.3" y="3" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 4.2h7.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="2.3" y="6.8" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 8h7.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="2.3" y="10.6" width="2.4" height="2.4" rx=".6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.3 11.8h4.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
};
