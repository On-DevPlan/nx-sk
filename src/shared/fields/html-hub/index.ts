// html-hub（HTML 原型库）的值规格：前后端共用的纯函数，零依赖。
//
// 一个字段管理多个 HTML 原型演示；每个演示可并存多套风格（slots: html / css / js），
// 每次保存把改动前推入该风格的编辑历史（最近 5 条）。值模型与共用算子见 ../../hub.ts。
import type { HubDoc } from '../types.ts';
import {
  HUB_HISTORY_KEEP, HUB_META, HUB_SCHEMAS, HUB_SLOTS, formatHubDoc, hubActiveStyle, hubCounts,
  hubFindDemo, hubPreviewDocument, hubSummary, parseHubDoc,
} from '../../hub.ts';

export const HTML_HUB_KIND = 'html-hub' as const;
export const HTML_HUB_SCHEMA = HUB_SCHEMAS['html-hub'];
export const HTML_HUB_SLOTS = HUB_SLOTS['html-hub'];
export const HTML_HUB_KEEP = HUB_HISTORY_KEEP;

export function parseHtmlHub(raw: unknown): HubDoc {
  return parseHubDoc(raw, HTML_HUB_KIND);
}

export function htmlHubHasContent(doc: HubDoc): boolean {
  return hubCounts(doc).demos > 0 || !!doc.title?.trim() || !!doc.summary?.trim();
}

export function htmlHubSummary(doc: HubDoc): string {
  return hubSummary(doc);
}

export function formatHtmlHub(doc: HubDoc): string[] {
  return formatHubDoc(doc, HTML_HUB_KIND);
}

export function htmlHubPreviewDocument(slots: Record<string, string>): string {
  return hubPreviewDocument(HTML_HUB_KIND, slots);
}

export { HUB_META, hubActiveStyle, hubFindDemo };
