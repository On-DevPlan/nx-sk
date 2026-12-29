import { lazyControl, type FieldUiManifest } from '../manifest.ts';
import { parseBinaryAsset } from '../../../../../shared/binary-asset.ts';

export const ui: FieldUiManifest = {
  type: 'blender',
  Control: lazyControl(() => import('./index.tsx').then((m) => m.BlenderControl)),
  doc: { Component: lazyControl(() => import('./doc.ts').then((m) => m.BlenderDoc)), kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true, listCount: true },
  glyph: (
    <>
      <path d="M8 2.5 13.5 5.6v5.8L8 14.5 2.5 11.4V5.6L8 2.5Z" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinejoin="round" />
      <path d="M2.5 5.6 8 8.7l5.5-3.1M8 8.7v5.8" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinejoin="round" />
    </>
  ),
  listCount: (value) => {
    try {
      const doc = parseBinaryAsset(value, 'blender');
      const styles = doc.items.reduce((n, it) => n + it.styles.length, 0);
      return doc.items.length ? { groups: styles, items: doc.items.length } : null;
    } catch { return null; }
  },
};
