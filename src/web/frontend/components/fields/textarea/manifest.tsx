import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// textarea 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'textarea',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.TextareaControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.TextareaDoc)), kind: 'section', role: 'peek', enter: false, convertExcluded: false },
  caps: { plain: true, peek: true },
  glyph: (
    <path d="M2.6 4h10.8M2.6 8h10.8M2.6 12h6.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  ),
};
