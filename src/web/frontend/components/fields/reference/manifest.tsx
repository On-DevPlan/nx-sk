import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// reference 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'reference',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.ReferenceControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.ReferenceDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: { convertible: false },
  glyph: (
    <>
      <path d="M6.7 9.3a2.5 2.5 0 0 0 3.6 0l1.9-1.9a2.5 2.5 0 0 0-3.6-3.6l-1 1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M9.3 6.7a2.5 2.5 0 0 0-3.6 0L3.8 8.6a2.5 2.5 0 0 0 3.6 3.6l1-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
};
