import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import './visualize.css';

// visualize 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'visualize',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.VisualizeControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.VisualizeDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <path d="M8 2.3l5.7 5.7L8 13.7 2.3 8z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="1.4" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
};
