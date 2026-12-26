// html-hub 的**长数据分片存储**：一张入口卡片（一个演示 / 展示入口页）= 一条内置 long-data。
//
// 字段值 JSON 只留卡片与风格的轻量元数据（demo 的 name / label / desc / tags / activeStyle、
// 每个 style 的 name / desc / link / historyCount）；演示用 `data: "long-data:<id>"` 指向它
// 整张卡片的内容 —— payload = 该演示下全部风格的 `{ name, slots, history }`。
// 归组键 = 字段值行 id（field_data_id）；读取不回填长内容（entry get / 列表保持小），
// 需要源码的命令（get / put / history）按演示显式 hydrate；写入（writeStore / 迁移）统一 compact。
// long-data 自身不做版本管理：风格编辑历史仍由现有 history[] 逻辑管。
//
// 写回时的合并纪律（避免把没加载的风格误清空）：
//   · 某套风格带内联内容（slots 非空或 history 非空）→ 以它为准；
//   · 否则沿用已存 long-data 里同名风格的 slots / history（纯紧凑回写 = 原样保留）；
//   · payload 只列当前 demo.styles 里的风格 → 被删的风格随之从长记录里去掉。
// 丢链接自愈（任务 #182）：字段值里的演示没有 `data` 链接（或链接失效）时，先按演示名认领
// 归属字段值行下同名的卡片级 long-data（ext.kind = html-hub/demo、ext.name = 演示名），
// 复用它的 id 与内容，绝不把真实内容当孤儿清掉；认领不到才当新演示开新行。
// v17 第一版（按风格分片、链接挂在 style.data 上）的存量值：读时兜底拼回、写时折叠成卡片级一条。
import { createHash } from 'node:crypto';
import type { Conn } from './db/driver.ts';
import { entryFieldId, fieldDataId } from './db/identity.ts';
import { nowIso } from './ids.ts';
import { HUB_HISTORY_KEEP, parseHubDoc, HUB_SCHEMAS, HUB_SLOTS } from '../shared/hub.ts';
import {
  findLongData, findLongDataMeta, newLongDataId, pruneOwnerLongData, saveLongData, setLongDataMeta,
  type LongDataRecord,
} from './long-data.ts';
import { formatLongDataRef, normalizeLongDataRef, parseLongDataRef } from '../shared/long-data.ts';
import type { HubDemo, HubDoc, HubHistoryEntry, HubStyle } from '../shared/fields/types.ts';

export const HUB_LONG_KIND = 'html-hub/demo';

/** 字段值行 id（field_data.id）：long-data 的 field_data_id 归属键。 */
export function hubOwnerFieldDataId(entryId: string, fieldKey: string): string {
  return fieldDataId(entryFieldId(entryId, fieldKey));
}

interface DemoPayloadStyle {
  name: string;
  slots: Record<string, string>;
  history: HubHistoryEntry[];
}

interface DemoPayload {
  styles: DemoPayloadStyle[];
}

function slotSizes(slots: Record<string, string> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const slot of HUB_SLOTS['html-hub']) out[slot] = (slots?.[slot] || '').length;
  return out;
}

function payloadSlotsOf(raw: unknown): Record<string, string> {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const slot of HUB_SLOTS['html-hub']) out[slot] = typeof o[slot] === 'string' ? String(o[slot]) : '';
  return out;
}

function payloadHistoryOf(raw: unknown): HubHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: HubHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const id = String(o.id ?? '').trim();
    if (!id) continue;
    out.push({ id, at: String(o.at ?? ''), slots: payloadSlotsOf(o.slots) });
    if (out.length >= HUB_HISTORY_KEEP) break;
  }
  return out;
}

function parsePayloadStyle(raw: unknown): DemoPayloadStyle | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = String(o.name ?? '').trim();
  if (!name) return null;
  return { name, slots: payloadSlotsOf(o.slots), history: payloadHistoryOf(o.history) };
}

/** 解析卡片级 payload `{ styles: [{ name, slots, history }] }`。 */
function parsePayload(text: unknown): DemoPayload {
  let parsed: unknown = text;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { return { styles: [] }; }
  }
  const o = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const list = Array.isArray(o.styles) ? o.styles : [];
  const styles: DemoPayloadStyle[] = [];
  for (const item of list) {
    const style = parsePayloadStyle(item);
    // 同名风格只留第一个（风格名是这张卡片内的定位键）。
    if (style && !styles.some((s) => s.name === style.name)) styles.push(style);
  }
  return { styles };
}

function payloadStyleOf(style: HubStyle): DemoPayloadStyle {
  return {
    name: style.name,
    slots: payloadSlotsOf(style.slots),
    history: payloadHistoryOf(style.history),
  };
}

function hasInlineStyle(style: HubStyle): boolean {
  if (HUB_SLOTS['html-hub'].some((slot) => (style.slots?.[slot] || '').trim())) return true;
  return (style.history || []).length > 0;
}

/** 一份卡片 payload 里装了多少内容（认领同名孤儿行时优先选有内容的；纯空记录得分 0）。 */
function payloadContentScore(styles: DemoPayloadStyle[]): number {
  let score = 0;
  for (const style of styles) {
    for (const slot of HUB_SLOTS['html-hub']) score += (style.slots[slot] || '').length;
    score += style.history.length * 1024;
  }
  return score;
}

/**
 * 归属字段值行下，与演示名匹配的卡片级 long-data（孤儿认领用）。
 *
 * 典型场景：旧版本进程 / 缓存旧前端把紧凑值按 v17 前的形状回写，演示的 `data` 链接被洗掉，
 * 但卡片级长记录还挂在同一个 field_data_id 下（ext.kind = html-hub/demo、ext.name = 演示名）。
 * 按 ext.name 认领它，内容才不会在下一次 compact 时被 prune 当孤儿删掉。
 */
function findOwnerCardRecord(owner: string, demoName: string, db: Conn): LongDataRecord | null {
  if (!owner || !demoName) return null;
  const rows = db.all(
    'SELECT id FROM field_data_long WHERE field_data_id = :owner ORDER BY created_at ASC, id ASC',
    { owner },
  );
  let best: LongDataRecord | null = null;
  let bestScore = -1;
  for (const row of rows) {
    const rec = findLongData(String(row.id), { includeValue: true }, db);
    if (!rec || rec.ext.kind !== HUB_LONG_KIND || String(rec.ext.name ?? '') !== demoName) continue;
    const score = payloadContentScore(parsePayload(rec.value).styles);
    if (score > bestScore) { best = rec; bestScore = score; }
  }
  return best;
}

function sigOf(payload: string): string {
  return createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

/** 这张入口卡片的 ext 元信息：卡片身份 + 各风格大小 / 历史数（列表简报只读它，不读 value）。 */
function extOf(demo: HubDemo, merged: DemoPayloadStyle[]): Record<string, unknown> {
  const byName = new Map(merged.map((s) => [s.name, s]));
  const styles = demo.styles.map((style) => {
    const p = byName.get(style.name);
    return {
      name: style.name,
      mode: style.link ? 'file' : 'inline',
      historyCount: p?.history?.length || style.historyCount || 0,
      sizes: slotSizes(p?.slots),
    };
  });
  return {
    kind: HUB_LONG_KIND,
    name: demo.name,
    label: demo.label || '',
    styleCount: demo.styles.length,
    historyCount: styles.reduce((n, s) => n + s.historyCount, 0),
    styles,
  };
}

/**
 * 把本次要落的 demo.styles 合并成卡片 payload 的风格清单：
 * 有内联内容的风格以本次为准，否则沿用已存 long-data 里同名风格；只保留当前存在的风格。
 */
function mergePayloadStyles(demo: HubDemo, stored: DemoPayloadStyle[]): DemoPayloadStyle[] {
  const byName = new Map(stored.map((s) => [s.name, s]));
  return demo.styles.map((style) => {
    if (hasInlineStyle(style)) return payloadStyleOf(style);
    const old = byName.get(style.name);
    return old ? { name: style.name, slots: old.slots, history: old.history } : payloadStyleOf(style);
  });
}

/** v17 第一版存量（按风格分片）：把 style.data 指向的旧记录（`{ slots, history }`）读成风格清单。 */
function legacyStylesOf(demo: HubDemo, db: Conn): DemoPayloadStyle[] {
  const out: DemoPayloadStyle[] = [];
  for (const style of demo.styles) {
    const id = parseLongDataRef(style.data);
    if (!id) continue;
    const rec = findLongData(id, { includeValue: true }, db);
    if (!rec) continue;
    let raw: unknown;
    try { raw = JSON.parse(rec.value); } catch { continue; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const o = raw as Record<string, unknown>;
    out.push({ name: style.name, slots: payloadSlotsOf(o.slots), history: payloadHistoryOf(o.history) });
  }
  return out;
}

function compactStyle(style: HubStyle, mergedStyle: DemoPayloadStyle | undefined): HubStyle {
  const compact: HubStyle = {
    name: style.name,
    slots: { html: '', css: '', js: '' },
    history: [],
    historyCount: mergedStyle?.history.length || style.historyCount || 0,
  };
  if (style.desc) compact.desc = style.desc;
  if (style.link) compact.link = style.link;
  if (style.createdAt) compact.createdAt = style.createdAt;
  if (style.updatedAt) compact.updatedAt = style.updatedAt;
  return compact;
}

function compactDemo(demo: HubDemo, id: string, sig: string, merged: DemoPayloadStyle[]): HubDemo {
  const byName = new Map(merged.map((s) => [s.name, s]));
  const out: HubDemo = {
    id: demo.id,
    name: demo.name,
    tags: demo.tags,
    activeStyle: demo.activeStyle,
    styles: demo.styles.map((style) => compactStyle(style, byName.get(style.name))),
    data: formatLongDataRef(id),
    sig,
  };
  if (demo.label) out.label = demo.label;
  if (demo.desc) out.desc = demo.desc;
  if (demo.updatedAt) out.updatedAt = demo.updatedAt;
  return out;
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
 * 把一份 html-hub 字段值压成「卡片 / 风格元数据 + 每张卡片一条 long-data 链接」并写入
 * field_data_long。写入路径（writeStore / v17 迁移 / 显式 compact）共用这一份；同步、可重复执行。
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
    let id = parseLongDataRef(demo.data);
    let rec = id ? findLongData(id, { includeValue: true }, db) : null;
    let stored: DemoPayloadStyle[];
    if (rec) {
      stored = parsePayload(rec.value).styles;
    } else {
      // 没有 data 链接 / 链接失效：先认领归属下同名的卡片级长记录（丢链接的存量自愈），
      // 再退回 v17 第一版按风格分片的旧记录，都没有就当新演示。
      const adopted = findOwnerCardRecord(owner, demo.name, db);
      if (adopted) {
        id = adopted.id;
        rec = adopted;
        stored = parsePayload(adopted.value).styles;
      } else {
        stored = legacyStylesOf(demo, db);
      }
    }
    const merged = mergePayloadStyles(demo, stored);
    const payload = JSON.stringify({ styles: merged });
    const ext = extOf(demo, merged);
    const sig = sigOf(payload);
    if (!id) id = newLongDataId();
    if (rec && rec.value === payload) {
      // 内容与已存记录一致（纯紧凑回写 / 只改元信息）：只同步 ext，不碰 value。
      if (JSON.stringify(rec.ext) !== JSON.stringify(ext)) setLongDataMeta(id, ext, db);
    } else {
      saveLongData({ id, fieldDataId: owner, value: payload, ext, at }, db);
    }
    referenced.add(id);
    demos.push(compactDemo(demo, id, sig, merged));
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

function applyStylesPayload(demo: HubDemo, styles: DemoPayloadStyle[]): boolean {
  const byName = new Map(styles.map((s) => [s.name, s]));
  let changed = false;
  for (const style of demo.styles) {
    const p = byName.get(style.name);
    if (!p) continue;
    const raw = style as unknown as { slots?: Record<string, string> };
    raw.slots = { ...(style.slots || {}), ...payloadSlotsOf(p.slots) };
    style.history = p.history;
    style.historyCount = p.history.length;
    changed = true;
  }
  return changed;
}

/** 读一张卡片的 payload：优先演示级 data 链接；v17 第一版存量按 style.data 兜底拼回。 */
function readDemoPayload(demo: HubDemo, db: Conn): DemoPayload | null {
  const id = parseLongDataRef(demo.data);
  if (id) {
    const rec = findLongData(id, { includeValue: true }, db);
    if (rec) return parsePayload(rec.value);
  }
  const legacy = legacyStylesOf(demo, db);
  return legacy.length ? { styles: legacy } : null;
}

/** 按需把 html-hub 文档里的所有演示从 long-data 回填成完整内容（CLI/服务内部用；读 entry 不走这里）。 */
export function hydrateHtmlHubDoc(raw: unknown, db: Conn): HubDoc {
  const doc = parseHubDoc(raw, 'html-hub');
  for (const demo of doc.demos) {
    const payload = readDemoPayload(demo, db);
    if (payload) applyStylesPayload(demo, payload.styles);
  }
  return parseHubDoc(doc, 'html-hub');
}

/** 只 hydrate 一张入口卡片（点击某张卡片时按它的 data 链接取整张内容：该演示的全部风格）。 */
export function hydrateHtmlHubDemo(raw: unknown, demoRef: unknown, db: Conn): HubDoc {
  const doc = parseHubDoc(raw, 'html-hub');
  const key = String(demoRef ?? '').trim();
  const demo = doc.demos.find((d) => d.name === key || d.id === key || (d.label || '') === key);
  if (demo) {
    const payload = readDemoPayload(demo, db);
    if (payload) applyStylesPayload(demo, payload.styles);
  }
  return parseHubDoc(doc, 'html-hub');
}

/** 兼容旧调用：按演示定位后 hydrate 整张卡片（payload 本来就是整张卡片的）。 */
export function hydrateHtmlHubStyle(raw: unknown, demoRef: unknown, _styleRef: unknown, db: Conn): HubDoc {
  return hydrateHtmlHubDemo(raw, demoRef, db);
}

/** 取某张入口卡片对应的 long-data 元信息（ext / bytes），不读 value；用于列表简报的大小与历史数。 */
export function demoLongMeta(demo: HubDemo, db: Conn) {
  if (!demo.data) return null;
  return findLongDataMeta(demo.data, db);
}

/** 判断一个演示的卡片链接是否合法（供测试 / 服务校验）。 */
export function demoDataRef(demo: HubDemo): string | null {
  return normalizeLongDataRef(demo.data);
}

/**
 * 把库里所有 html-hub 字段值重新压实一遍（v18 修复迁移用；幂等，可重复执行）。
 *
 * 修复对象：v17 之后被旧版本进程 / 缓存旧前端按 v17 前形状回写的值——演示没了 `data` 链接、
 * 风格只剩空 slots，但卡片级 long-data 还挂在归属下。重新压实会按演示名认领这些长记录，
 * 把 `data` / `sig` / 各风格 `historyCount` 补回字段值（内容原样保留，不新建空行）。
 * 返回字段值文本有变化的行数。
 */
export function compactAllHtmlHubFieldValues(db: Conn, at: string = nowIso()): number {
  const rows = db.all(
    `SELECT fd.id AS data_id, fd.value AS value, ef.entry_id AS entry_id, ef.key AS field_key
     FROM field_data fd JOIN entry_fields ef ON ef.id = fd.entry_field_id
     WHERE ef.type = 'html-hub'`,
  );
  let changed = 0;
  for (const r of rows) {
    const next = compactHtmlHubValue(db, {
      entryId: String(r.entry_id),
      fieldKey: String(r.field_key),
      fieldDataId: String(r.data_id),
      value: r.value,
      at,
    });
    const text = typeof next === 'string' ? next : JSON.stringify(next);
    if (text !== String(r.value)) {
      db.run('UPDATE field_data SET value = :value, updated_at = :at WHERE id = :id', {
        value: text, at, id: String(r.data_id),
      });
      changed += 1;
    }
  }
  return changed;
}
