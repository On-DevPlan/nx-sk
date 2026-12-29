import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import { hubCounts, parseHubDoc } from '../../../../../shared/hub.ts';

// html-hub 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'html-hub',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.HtmlHubControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.HtmlHubDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true, listCount: true },
  glyph: (
    <>
      <path d="M5.3 4.4L2.7 8l2.6 3.6M10.7 4.4L13.3 8l-2.6 3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.1 3.4L6.9 12.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  // hub 演示库：N 演示 / M 套风格
  listCount: (value) => {
    try {
      const c = hubCounts(parseHubDoc(value, 'html-hub'));
      return c.demos ? { groups: c.styles, items: c.demos } : null;
    } catch { return null; }
  },
};
