import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// bool 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'bool',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.BoolControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.BoolDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.2 8.2l2 2 3.7-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};
