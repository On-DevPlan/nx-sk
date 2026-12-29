import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import { hubCounts, parseHubDoc } from '../../../../../shared/hub.ts';

// svg-hub 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'svg-hub',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.SvgHubControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.SvgHubDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true, listCount: true },
  glyph: (
    <>
      <rect x="2.4" y="2.6" width="11.2" height="10.8" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 10.4l2.2-2.7 1.8 2 1.6-1.7 2 2.2" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="10" cy="5.7" r=".95" fill="currentColor" />
    </>
  ),
  // hub 演示库：N 演示 / M 套风格
  listCount: (value) => {
    try {
      const c = hubCounts(parseHubDoc(value, 'svg-hub'));
      return c.demos ? { groups: c.styles, items: c.demos } : null;
    } catch { return null; }
  },
};
