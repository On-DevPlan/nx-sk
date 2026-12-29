import type { FieldUiManifest } from '../manifest.ts';
import { RiveControl } from './index.tsx';
import { RiveDoc } from './doc.ts';
import { parseBinaryAsset } from '../../../../../shared/binary-asset.ts';

export const ui: FieldUiManifest = {
  type: 'rive',
  Control: RiveControl,
  doc: { Component: RiveDoc, kind: 'section', enter: false, convertExcluded: false },
  caps: { convertible: false, peek: true, listCount: true },
  glyph: (
    <>
      <path d="M3 12a5 5 0 0 1 5-5h1.5a3.5 3.5 0 0 1 0 7H8a5 5 0 0 1-5-5Z" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinejoin="round" />
      <circle cx="11" cy="5.2" r="1.7" stroke="currentColor" strokeWidth="1.2" fill="none" />
      <circle cx="11" cy="12" r="1.7" stroke="currentColor" strokeWidth="1.2" fill="none" />
    </>
  ),
  listCount: (value) => {
    try {
      const doc = parseBinaryAsset(value, 'rive');
      const styles = doc.items.reduce((n, it) => n + it.styles.length, 0);
      return doc.items.length ? { groups: styles, items: doc.items.length } : null;
    } catch { return null; }
  },
};
