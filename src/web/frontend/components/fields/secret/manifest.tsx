import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// secret 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'secret',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.SecretControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.SecretDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <rect x="3.5" y="7" width="9" height="6.4" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.7 7V5.5a2.3 2.3 0 0 1 4.6 0V7" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="8" cy="10.1" r=".9" fill="currentColor" />
    </>
  ),
};
