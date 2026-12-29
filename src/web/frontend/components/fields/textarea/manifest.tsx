import type { FieldUiManifest } from '../manifest.ts';
import { TextareaControl } from './index.tsx';
import { TextareaDoc } from './doc.ts';

// textarea 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'textarea',
  Control: TextareaControl,
  doc: { Component: TextareaDoc, kind: 'body', enter: true, convertExcluded: false },
  caps: { plain: true },
  glyph: (
    <path d="M2.6 4h10.8M2.6 8h10.8M2.6 12h6.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  ),
};
