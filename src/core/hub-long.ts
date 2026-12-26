// html-hub 的**长数据分片存储**：一个风格 = 一条内置 long-data（field_data_long）记录。
//
// 字段值 JSON 只留轻量元数据（demo/style 名称、desc、tags、activeStyle、文件链接 link），
// 每个 style 用 `data: "long-data:<id>"` 指向它的长内容（slots + 编辑历史 history）。
// 归组键 = 字段值行 id（field_data_id）；读取不回填长内容（entry get / 列表保持小），
// 需要源码的命令（get / put / history）显式 hydrate；写入（writeStore / 迁移）统一 compact。
// long-data 自身不做版本管理：style 的编辑历史仍由现有 history[] 逻辑管。
import { createHash } from 'node:crypto';
import type { Conn } from './db/driver.ts';
import { entryFieldId, fieldDataId } from './db/identity.ts';
import { nowIso } from './ids.ts';
import { parseHubDoc, HUB_SCHEMAS, HUB_SLOTS } from '../shared/hub.ts';
import {
  findLongData, findLongDataMeta, newLongDataId, pruneOwnerLongData, saveLongData, setLongDataMeta,
} from './long-data.ts';
import { formatLongDataRef, normalizeLongDataRef, parseLongDataRef } from '../shared/long-data.ts';
import type { HubDemo, HubDoc, HubHistoryEntry, HubStyle } from '../shared/fields/types.ts';

export const HUB_LONG_KIND = 'html-hub/style';

/** 字段值行 id（field_data.id）：long-data 的 field_data_id 归属键。 */
export function hubOwnerFieldDataId(entryId: string, fieldKey: string): string {
  return fieldDataId(entryFieldId(entryId, fieldKey));
}

function payloadOf(style: HubStyle): string {
  return JSON.stringify({ slots: style.slots || {}, history: style.history || [] });
}

function sigOf(payload: string): string {
  return createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

function extOf(style: HubStyle): Record<string, unknown> {
  const sizes: Record<string, number> = {};
  for (const slot of HUB_SLOTS['html-hub']) sizes[slot] = (style.slots?.[slot] || '').length;
  return {
    kind: HUB_LONG_KIND,
    name: style.name,
    desc: style.desc || '',
    historyCount: (style.history || []).length,
    sizes,
  };
}

function hasInlineContent(style: HubStyle): boolean {
  const slots = style.slots || {};
  if (HUB_SLOTS['html-hub'].some((slot) => (slots[slot] || '').trim())) return true;
  return (style.history || []).length > 0;
}

interface CompactInput {
  entryId: string;
  fieldKey: string;
  /** 已知实际 field_data.id（迁移时用）；缺省按 entryId + fieldKey 确定性推导。 */
  fieldDataId?: string;
  value: unknown;
  at?: string;
}

/**
 * 把一份 html-hub 字段值压成「元数据 + long-data 链接」并写入 field_data_long。
 * 写入路径（writeStore / v17 迁移 / 显式 compact）共用这一份；同步、可重复执行。
 * 紧凑值里没有 slots/history 的风格（只有 data 链接）**不覆盖**它的长记录，避免把
 * 未加载的原始内容误清空。
 */
export function compactHtmlHubValue(db: Conn, input: CompactInput): unknown {
  const at = String(input.at || nowIso());
  const owner = input.fieldDataId || hubOwnerFieldDataId(input.entryId, input.fieldKey);
  let raw: unknown = input.value;
  if (raw === null || raw === undefined || raw === '') {
    // 字段清空 / 值变成 null：归属的长记录一并清掉（否则孤儿挂在已清空的字段值下）。
    pruneOwnerLongData(owner, [], db);
    return input.value;
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) { pruneOwnerLongData(owner, [], db); return input.value; }
    try { raw = JSON.parse(text); } catch { return input.value; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return input.value;
  const doc = parseHubDoc(raw, 'html-hub');
  const referenced = new Set<string>();
  const demos: HubDemo[] = [];
  for (const demo of doc.demos) {
    const styles: HubStyle[] = [];
    for (const style of demo.styles) {
      const existingId = parseLongDataRef(style.data);
      let id = existingId;
      let sig = style.sig || '';
      if (existingId) {
        if (hasInlineContent(style)) {
          const payload = payloadOf(style);
          sig = sigOf(payload);
          saveLongData({
            id: existingId, fieldDataId: owner, value: payload, ext: extOf(style), at,
          }, db);
        } else {
          // 未加载 / 空内容：保留原值，只同步名称 / 描述等元信息。
          const meta = findLongDataMeta(existingId, db);
          if (!sig && meta) {
            const rec = findLongData(existingId, { includeValue: true }, db);
            if (rec) sig = sigOf(rec.value);
          }
          if (meta) {
            setLongDataMeta(existingId, {
              ...meta.ext, kind: HUB_LONG_KIND, name: style.name, desc: style.desc || '',
            }, db);
          } else {
            const payload = payloadOf(style);
            sig = sigOf(payload);
            saveLongData({ id: existingId, fieldDataId: owner, value: payload, ext: extOf(style), at }, db);
          }
        }
      } else {
        id = newLongDataId();
        const payload = payloadOf(style);
        sig = sigOf(payload);
        saveLongData({
          id, fieldDataId: owner, value: payload, ext: extOf(style), at,
        }, db);
      }
      const ref = formatLongDataRef(id!);
      referenced.add(id!);
      const compact: HubStyle = {
        name: style.name,
        slots: { html: '', css: '', js: '' },
        history: [],
        data: ref,
        historyCount: (style.history || []).length || style.historyCount || 0,
        ...(sig ? { sig } : {}),
      };
      if (style.desc) compact.desc = style.desc;
      if (style.link) compact.link = style.link;
      if (style.createdAt) compact.createdAt = style.createdAt;
      if (style.updatedAt) compact.updatedAt = style.updatedAt;
      styles.push(compact);
    }
    const d: HubDemo = {
      id: demo.id, name: demo.name, tags: demo.tags, activeStyle: demo.activeStyle,
      styles,
    };
    if (demo.label) d.label = demo.label;
    if (demo.desc) d.desc = demo.desc;
    if (demo.updatedAt) d.updatedAt = demo.updatedAt;
    demos.push(d);
  }
  pruneOwnerLongData(owner, referenced, db);
  const out: HubDoc = {
    v: 1,
    schema: HUB_SCHEMAS['html-hub'],
    demos,
  };
  if (doc.title) out.title = doc.title;
  if (doc.summary) out.summary = doc.summary;
  if (doc.updatedAt) out.updatedAt = doc.updatedAt;
  return out;
}

interface StylePayload {
  slots?: Record<string, unknown>;
  history?: unknown[];
}

function applyPayload(style: HubStyle, payload: StylePayload): boolean {
  let changed = false;
  if (payload.slots && typeof payload.slots === 'object' && !Array.isArray(payload.slots)) {
    const raw = style as unknown as { slots?: Record<string, string> };
    raw.slots = {
      ...(style.slots || {}),
      ...Object.fromEntries(HUB_SLOTS['html-hub'].map((slot) => [slot, typeof payload.slots![slot] === 'string' ? String(payload.slots![slot]) : (style.slots?.[slot] || '')])),
    };
    changed = true;
  }
  if (Array.isArray(payload.history)) {
    style.history = payload.history as HubHistoryEntry[];
    changed = true;
  }
  if (changed) style.historyCount = (style.history || []).length;
  return changed;
}

function readStylePayload(style: HubStyle, db: Conn): boolean {
  if (!style.data) return false;
  const rec = findLongData(style.data, { includeValue: true }, db);
  if (!rec) return false;
  try {
    const parsed = JSON.parse(rec.value);
    if (parsed && typeof parsed === 'object') return applyPayload(style, parsed as StylePayload);
  } catch { /* 脏值按未加载处理 */ }
  return false;
}

/** 按需把 html-hub 文档里的所有 style 从 long-data 回填成完整内容（CLI/服务内部用；读 entry 不走这里）。 */
export function hydrateHtmlHubDoc(raw: unknown, db: Conn): HubDoc {
  const doc = parseHubDoc(raw, 'html-hub');
  for (const demo of doc.demos) {
    for (const style of demo.styles) readStylePayload(style, db);
  }
  return parseHubDoc(doc, 'html-hub');
}

/** 只 hydrate 指定演示 / 风格（Peek 点击某一套风格时用；其它风格保持链接）。 */
export function hydrateHtmlHubStyle(raw: unknown, demoRef: unknown, styleRef: unknown, db: Conn): HubDoc {
  const doc = parseHubDoc(raw, 'html-hub');
  const key = String(demoRef ?? '').trim();
  const demo = doc.demos.find((d) => d.name === key || d.id === key || (d.label || '') === key);
  if (!demo) return doc;
  const styleKey = String(styleRef ?? '').trim();
  const style = styleKey
    ? demo.styles.find((s) => s.name === styleKey)
    : (demo.styles.find((s) => s.name === demo.activeStyle) || demo.styles[0]);
  if (style) readStylePayload(style, db);
  return parseHubDoc(doc, 'html-hub');
}

/** 取某风格对应的 long-data 元信息（ext / bytes），不读 value；用于列表简报里的大小与历史数。 */
export function styleLongMeta(style: HubStyle, db: Conn) {
  if (!style.data) return null;
  return findLongDataMeta(style.data, db);
}

/** 判断一个风格引用是否合法（供测试 / 服务校验）。 */
export function styleDataRef(style: HubStyle): string | null {
  return normalizeLongDataRef(style.data);
}
