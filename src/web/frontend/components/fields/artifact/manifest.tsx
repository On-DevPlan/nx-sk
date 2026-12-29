import type { FieldUiManifest } from '../manifest.ts';
import { ArtifactControl } from './index.tsx';
import { ArtifactDoc } from './doc.ts';

// artifact 的面板 UI manifest：控件 / 文档适配 / 能力 / 字形 / 列表计数 / 菜单动作。
export const ui: FieldUiManifest = {
  type: 'artifact',
  Control: ArtifactControl,
  doc: { Component: ArtifactDoc, kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true },
  glyph: (
    <>
      <path d="M6.6 2.6l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M11.7 9.1l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </>
  ),
};
