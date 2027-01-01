import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import { fileFieldMenuExtras } from './menu.ts';

// file 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'file',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.FileControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.FileDoc)), kind: 'section', role: 'media', enter: false, convertExcluded: false },
  caps: { convertible: false },
  glyph: (
    <>
      <path d="M4.1 2.6h4.6L12 5.9v7.5a1 1 0 0 1-1 1H4.1a1 1 0 0 1-1-1V3.6a1 1 0 0 1 1-1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8.7 2.6v3.3H12" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  menuExtras: fileFieldMenuExtras,
};
