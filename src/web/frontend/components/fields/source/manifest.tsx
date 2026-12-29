import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// source 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'source',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.SourceControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.SourceDoc)), kind: 'inline', enter: false, convertExcluded: true },
  caps: { addable: false, convertible: false, selfHead: true, builtinBag: true, peek: true },
  glyph: (
    <>
      <path d="M2.4 9.2l1.9-5.3a1.2 1.2 0 0 1 1.1-.8h5.2a1.2 1.2 0 0 1 1.1.8l1.9 5.3v2.7a1.2 1.2 0 0 1-1.2 1.2H3.6a1.2 1.2 0 0 1-1.2-1.2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M2.4 9.2h3.2l.8 1.6h3.2l.8-1.6h3.2" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
};
