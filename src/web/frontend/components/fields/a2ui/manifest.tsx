import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import './a2ui.css';

// a2ui 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形。
export const ui: FieldUiManifest = {
  type: 'a2ui',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.A2uiControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.A2uiDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.4 6.1h11.2" stroke="currentColor" strokeWidth="1.1" />
      <path d="M6.7 6.1v7.1" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
};