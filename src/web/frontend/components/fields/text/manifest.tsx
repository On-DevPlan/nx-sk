import type { FieldUiManifest } from '../manifest.ts';
import { TextControl } from './index.tsx';
import { TextDoc } from './doc.ts';

// text 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'text',
  Control: TextControl,
  doc: { Component: TextDoc, kind: 'body', enter: true, convertExcluded: false },
  caps: { plain: true },
  glyph: <path d="M3.6 3.6h8.8M8 3.6v8.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />,
};
