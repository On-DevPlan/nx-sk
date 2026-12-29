import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import { parseMindMap, mindMapNodeCount } from '../../../../../shared/fields/mindmap/index.ts';
import './mindmap.css';

// mindmap 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'mindmap',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.MindMapFieldControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.MindMapDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <rect x="6.1" y="6.4" width="3.8" height="3.2" rx=".9" stroke="currentColor" strokeWidth="1.2" />
      <rect x="1.8" y="2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="10.8" y="2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="1.8" y="11.2" width="3.4" height="2.8" rx=".8" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 4.8v2.2h2.6M12.5 4.8v2.2H9.9M3.5 11.2V9h2.6" stroke="currentColor" strokeWidth="1.1" />
    </>
  ),
  listCount: (value) => {
    try {
      const n = mindMapNodeCount(parseMindMap(value));
      return n ? { groups: 0, items: n } : null;
    } catch { return null; }
  },
};
