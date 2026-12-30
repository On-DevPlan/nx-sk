import { lazyControl, type FieldUiManifest } from '../manifest.ts';

// table 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'table',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.TableControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.TableDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <rect x="2.4" y="3" width="11.2" height="10" rx="1.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.4 6.2h11.2M2.4 9.6h11.2M6.3 6.2V13M9.7 6.2V13" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
};
