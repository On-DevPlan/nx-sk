import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// dbdesign 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'dbdesign',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.DbDesignControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.DbDesignDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <ellipse cx="8" cy="4.3" rx="4.6" ry="1.9" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.4 4.3v7.3c0 1 2.1 1.9 4.6 1.9s4.6-.9 4.6-1.9V4.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.4 8c0 1 2.1 1.9 4.6 1.9S12.6 9 12.6 8" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
};
