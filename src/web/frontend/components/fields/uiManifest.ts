// 面板字段 UI manifest 的**机械聚合**（字段架构评审 N01）：每个类型的知识住在
// components/fields/<type>/manifest.tsx；本文件只做 Record<FieldType, FieldUiManifest> 装配。
// 加类型时与 FIELD_TYPES 一起补一行，漏了 tsc 报缺属性。
import type { FieldType } from '../../../../shared/fields/types.ts';
import type { FieldUiManifest } from './manifest.ts';
import { ui as textUi } from './text/manifest.tsx';
import { ui as textareaUi } from './textarea/manifest.tsx';
import { ui as numberUi } from './number/manifest.tsx';
import { ui as dateUi } from './date/manifest.tsx';
import { ui as monthUi } from './month/manifest.tsx';
import { ui as boolUi } from './bool/manifest.tsx';
import { ui as selectUi } from './select/manifest.tsx';
import { ui as tagsUi } from './tags/manifest.tsx';
import { ui as entrylistUi } from './entrylist/manifest.tsx';
import { ui as tableUi } from './table/manifest.tsx';
import { ui as sourceUi } from './source/manifest.tsx';
import { ui as secretUi } from './secret/manifest.tsx';
import { ui as fileUi } from './file/manifest.tsx';
import { ui as mdUi } from './md/manifest.tsx';
import { ui as shortcutUi } from './shortcut/manifest.tsx';
import { ui as referenceUi } from './reference/manifest.tsx';
import { ui as grillUi } from './grill/manifest.tsx';
import { ui as artifactUi } from './artifact/manifest.tsx';
import { ui as quickUi } from './quick/manifest.tsx';
import { ui as dbdesignUi } from './dbdesign/manifest.tsx';
import { ui as mindmapUi } from './mindmap/manifest.tsx';
import { ui as visualizeUi } from './visualize/manifest.tsx';
import { ui as svgHubUi } from './svg-hub/manifest.tsx';
import { ui as htmlHubUi } from './html-hub/manifest.tsx';
import { ui as riveUi } from './rive/manifest.tsx';
import { ui as blenderUi } from './blender/manifest.tsx';

export const FIELD_UI: Record<FieldType, FieldUiManifest> = {
  text: textUi,
  textarea: textareaUi,
  number: numberUi,
  date: dateUi,
  month: monthUi,
  bool: boolUi,
  select: selectUi,
  tags: tagsUi,
  entrylist: entrylistUi,
  table: tableUi,
  source: sourceUi,
  secret: secretUi,
  file: fileUi,
  md: mdUi,
  shortcut: shortcutUi,
  reference: referenceUi,
  grill: grillUi,
  artifact: artifactUi,
  quick: quickUi,
  dbdesign: dbdesignUi,
  mindmap: mindmapUi,
  visualize: visualizeUi,
  'svg-hub': svgHubUi,
  'html-hub': htmlHubUi,
  rive: riveUi,
  blender: blenderUi,
};
