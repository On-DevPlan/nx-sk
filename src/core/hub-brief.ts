// hub 字段（svg-hub / html-hub）对外简报形状：CLI JSON、HTTP 响应与面板都用这一份。
import { HUB_SLOTS, hubDemoLabel, type HubKind } from '../shared/hub.ts';
import type { HubLocated } from './hub-store.ts';
import type { HubDemo, HubStyle } from '../shared/fields/types.ts';

export function hubBase(loc: HubLocated) {
  return {
    kind: loc.kind,
    entry: loc.entryId,
    entryTitle: loc.entryTitle,
    field: loc.fieldKey,
    fieldLabel: loc.fieldLabel,
  };
}

export function slotSizes(kind: HubKind, slots: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const slot of HUB_SLOTS[kind]) out[slot] = (slots[slot] || '').length;
  return out;
}

export function styleBrief(
  kind: HubKind,
  style: HubStyle,
  active: string | undefined,
  slots?: Record<string, string>,
  missing: string[] = [],
) {
  const effective = slots ?? style.slots;
  return {
    name: style.name,
    desc: style.desc || '',
    active: style.name === active,
    historyCount: (style.history || []).length || style.historyCount || 0,
    sizes: slotSizes(kind, effective),
    mode: style.link ? ('file' as const) : ('inline' as const),
    link: style.link || null,
    missing,
    updatedAt: style.updatedAt || '',
  };
}

export interface HubDemoBrief {
  id: string;
  name: string;
  label: string;
  display: string;
  desc: string;
  tags: string[];
  activeStyle: string;
  /** html-hub 紧凑值里这张入口卡片的 long-data 定位（`long-data:<id>`）；无则空串。 */
  longData: string;
  updatedAt: string;
  styles: ReturnType<typeof styleBrief>[];
}

export function demoBrief(kind: HubKind, demo: HubDemo): HubDemoBrief;
export function demoBrief(kind: HubKind, demo: HubDemo | undefined): HubDemoBrief | null;
export function demoBrief(kind: HubKind, demo: HubDemo | undefined): HubDemoBrief | null {
  if (!demo) return null;
  return {
    id: demo.id,
    name: demo.name,
    label: demo.label || '',
    display: hubDemoLabel(demo),
    desc: demo.desc || '',
    tags: demo.tags,
    activeStyle: demo.activeStyle || '',
    longData: demo.data || '',
    updatedAt: demo.updatedAt || '',
    styles: demo.styles.map((s) => styleBrief(kind, s, demo.activeStyle)),
  };
}
