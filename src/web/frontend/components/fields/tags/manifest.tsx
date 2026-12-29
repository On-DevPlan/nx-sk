import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// tags 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'tags',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.TagsControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.TagsDoc)), kind: 'inline', enter: false, convertExcluded: false },
  caps: {},
  glyph: (
    <>
      <path d="M7.7 2.6H3.5a.9.9 0 0 0-.9.9v4.2l5.9 5.9 4.7-4.7-5.5-6.3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="5.7" cy="5.7" r=".95" fill="currentColor" />
    </>
  ),
};
