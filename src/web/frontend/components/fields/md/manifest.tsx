import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// md 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'md',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.MdControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.MdDoc)), kind: 'section', role: 'peek', enter: false, convertExcluded: false },
  caps: { plain: true, peek: true },
  glyph: (
    <>
      <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="5.6" cy="6" r=".95" fill="currentColor" />
      <path d="M3.6 10.2l2.6-2.8 2.1 2.2 1.7-1.6 2 1.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M3.8 12.1h8.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </>
  ),
};
