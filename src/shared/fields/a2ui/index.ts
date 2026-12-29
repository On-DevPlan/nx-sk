// a2ui（A2UI 组件面）的纯函数解析 / 格式化 / 转协议消息（零依赖，前后端共用）。
//
// 值 = A2UI v1.0 的一份 surface 快照（A2uiDoc）：
//   · components：官方 updateComponents 的**邻接表**（每项 {id, component, ...props}，
//     必须有 id='root' 的根组件；children 用 id 引用兄弟条目）；
//   · dataModel：surface 的数据模型（输入类组件把改动回写到它）；
//   · 也接受官方 v1.0 的**消息流**（messages[]：createSurface / updateComponents /
//     updateDataModel），解析时收成同一份快照。
//
// 这里只做形状归一（不校验组件 props 是否合 catalog schema）：渲染与校验都在面板里
// 走官方 @a2ui/web_core 的 MessageProcessor + @a2ui/react 的 A2uiSurface。
import type { A2uiComponentNode, A2uiDoc } from '../types.ts';

/** 官方 basic v1 catalog 的 id（= `@a2ui/web_core` 的 basicCatalog.id）。 */
export const A2UI_BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
export const A2UI_SCHEMA = 'nx-sk/a2ui@1';
export const A2UI_DEFAULT_SURFACE_ID = 'main';

/** 官方 basic v1 catalog 的 18 个组件（面板的提示文字 / 测试共用）。 */
export const A2UI_BASIC_COMPONENTS = [
  'Text', 'Image', 'Icon', 'Video', 'AudioPlayer', 'Row', 'Column', 'List', 'Card', 'Tabs',
  'Modal', 'Divider', 'Button', 'TextField', 'CheckBox', 'ChoicePicker', 'Slider', 'DateTimeInput',
] as const;

const MAX_COMPONENTS = 400;
const MAX_TEXT = 200_000;
const MAX_TITLE = 300;
const MAX_SUMMARY = 4_000;
const MAX_DSL = 400_000;

function str(v: unknown, max = MAX_TEXT): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

function blank(): A2uiDoc {
  return { v: 1, schema: A2UI_SCHEMA, components: [] };
}

function asNode(raw: unknown): A2uiComponentNode | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = str(row.id, 200).trim();
  const component = str(row.component, 80).trim();
  if (!id || !component) return null;
  return { ...row, id, component } as A2uiComponentNode;
}

function asDataModel(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  let text = '';
  try { text = JSON.stringify(raw); } catch { return undefined; }
  if (text.length > MAX_DSL) return undefined;
  return raw as Record<string, unknown>;
}

/** 按 JSON Pointer（`/a/b`）把值写进根对象（updateDataModel 的非根路径）。 */
function setPointer(root: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.replace(/^\//, '').split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~')).filter(Boolean);
  if (!parts.length) return;
  let cur: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    const next = cur[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) cur[key] = {};
    cur = cur[key] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
}

interface Snapshot {
  surfaceId: string;
  catalogId: string;
  components: unknown[];
  dataModel?: Record<string, unknown>;
}

/**
 * 官方 v1.0 消息流 → 取**第一个** surface 的快照。
 * 支持 `{version:'1.0', createSurface|updateComponents|updateDataModel}` 三种消息；
 * 没有可识别的消息返回 null（调用方退回空文档）。
 */
function snapshotFromMessages(messages: unknown[]): Snapshot | null {
  let surfaceId = '';
  let catalogId = '';
  let components: unknown[] = [];
  let dataModel: Record<string, unknown> | undefined;
  let hasSurface = false;

  for (const raw of messages) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const m = raw as Record<string, unknown>;
    const create = m.createSurface;
    if (create && typeof create === 'object' && !Array.isArray(create)) {
      const c = create as Record<string, unknown>;
      const sid = str(c.surfaceId, 200).trim();
      if (sid && !hasSurface) {
        surfaceId = sid;
        catalogId = str(c.catalogId, 300).trim();
        hasSurface = true;
      }
      continue;
    }
    const update = m.updateComponents;
    if (update && typeof update === 'object' && !Array.isArray(update)) {
      const u = update as Record<string, unknown>;
      const sid = str(u.surfaceId, 200).trim();
      if (!surfaceId) surfaceId = sid;
      if (sid === surfaceId && Array.isArray(u.components)) {
        components = u.components;
        hasSurface = true;
      }
      continue;
    }
    const dm = m.updateDataModel;
    if (dm && typeof dm === 'object' && !Array.isArray(dm)) {
      const d = dm as Record<string, unknown>;
      const sid = str(d.surfaceId, 200).trim();
      if (!surfaceId) surfaceId = sid;
      if (sid !== surfaceId) continue;
      const path = str(d.path, 400).trim() || '/';
      if (path === '/') {
        dataModel = asDataModel(d.value) ?? dataModel;
      } else {
        dataModel = dataModel ?? {};
        setPointer(dataModel, path, d.value);
      }
    }
  }
  if (!hasSurface) return null;
  return { surfaceId: surfaceId || A2UI_DEFAULT_SURFACE_ID, catalogId, components, dataModel };
}

/** 任意输入 → A2uiDoc；空 / 坏输入给空文档（读侧不因一份坏 JSON 把条目打挂）。 */
export function parseA2ui(raw: unknown): A2uiDoc {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return blank();
    try { value = JSON.parse(text); } catch { return blank(); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return blank();
  const o = value as Record<string, unknown>;

  let componentsRaw: unknown[] = Array.isArray(o.components) ? o.components : [];
  let surfaceId = str(o.surfaceId, 200).trim();
  let catalogId = str(o.catalogId, 300).trim();
  let dataModel = asDataModel(o.dataModel);

  // 兼容官方消息流：`{messages: [{version:'1.0', createSurface…}, …]}`。
  if (!componentsRaw.length && Array.isArray(o.messages)) {
    const snap = snapshotFromMessages(o.messages);
    if (snap) {
      componentsRaw = snap.components;
      surfaceId = surfaceId || snap.surfaceId;
      catalogId = catalogId || snap.catalogId;
      dataModel = dataModel ?? snap.dataModel;
    }
  }

  const seen = new Set<string>();
  const components: A2uiComponentNode[] = [];
  for (const item of componentsRaw.slice(0, MAX_COMPONENTS)) {
    const node = asNode(item);
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    components.push(node);
  }

  const doc: A2uiDoc = { v: 1, schema: A2UI_SCHEMA, components };
  const title = str(o.title, MAX_TITLE).trim();
  const summary = str(o.summary, MAX_SUMMARY).trim();
  const updatedAt = str(o.updatedAt, 100).trim();
  if (title) doc.title = title;
  if (summary) doc.summary = summary;
  if (surfaceId) doc.surfaceId = surfaceId;
  if (catalogId) doc.catalogId = catalogId;
  if (dataModel) doc.dataModel = dataModel;
  if (updatedAt) doc.updatedAt = updatedAt;
  return doc;
}

/** 是否有可展示内容：空文档不落盘（coerce 返回 null）。 */
export function a2uiHasContent(doc: A2uiDoc): boolean {
  return doc.components.length > 0 || !!doc.title?.trim() || !!doc.summary?.trim();
}

/** 用到的组件名（去重，按出现顺序）。 */
export function a2uiComponentNames(doc: A2uiDoc): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of doc.components) {
    if (seen.has(c.component)) continue;
    seen.add(c.component);
    out.push(c.component);
  }
  return out;
}

/** 缺 root 组件时的可读提示；有 root 返回空串。 */
export function a2uiRootProblem(doc: A2uiDoc): string {
  if (!doc.components.length) return '还没有组件：components 是空的';
  if (!doc.components.some((c) => c.id === 'root')) return 'components 里缺 id 为 root 的根组件';
  return '';
}

/** 解析后要用的 catalog：空 = 官方 basic v1；返回 null 表示文档引用了未注册的 catalog。 */
export function a2uiCatalogId(doc: A2uiDoc): string | null {
  const id = doc.catalogId?.trim();
  if (!id || id === A2UI_BASIC_CATALOG_ID) return A2UI_BASIC_CATALOG_ID;
  return null;
}

/** 模板 / 列表摘要：一行讲清这是什么。 */
export function a2uiSummary(doc: A2uiDoc): string {
  const title = doc.title?.trim() || '未命名 a2ui';
  return `${title} · ${doc.components.length} 组件`;
}

/** CLI / 模板的人读行。 */
export function formatA2ui(doc: A2uiDoc): string[] {
  const lines = [a2uiSummary(doc)];
  if (doc.summary?.trim()) lines.push(doc.summary.trim());
  const names = a2uiComponentNames(doc);
  if (names.length) lines.push(`组件：${names.slice(0, 12).join('、')}${names.length > 12 ? ` 等 ${names.length} 种` : ''}`);
  if (doc.dataModel && Object.keys(doc.dataModel).length) lines.push(`数据模型：${Object.keys(doc.dataModel).length} 个顶层键`);
  const problem = a2uiRootProblem(doc);
  if (problem) lines.push(`注意：${problem}`);
  return lines;
}

/** A2UI v1.0 官方协议消息（喂给 @a2ui/web_core 的 MessageProcessor.processMessages）。 */
export interface A2uiMessage {
  version: '1.0';
  createSurface?: { surfaceId: string; catalogId: string };
  updateComponents?: { surfaceId: string; components: A2uiComponentNode[] };
  updateDataModel?: { surfaceId: string; path: string; value: unknown };
}

/** 快照 → 官方 v1.0 消息序列：createSurface → updateComponents →（有数据模型时）updateDataModel。 */
export function a2uiToMessages(doc: A2uiDoc): A2uiMessage[] {
  const surfaceId = doc.surfaceId?.trim() || A2UI_DEFAULT_SURFACE_ID;
  const catalogId = a2uiCatalogId(doc) ?? A2UI_BASIC_CATALOG_ID;
  const messages: A2uiMessage[] = [
    { version: '1.0', createSurface: { surfaceId, catalogId } },
    { version: '1.0', updateComponents: { surfaceId, components: doc.components } },
  ];
  if (doc.dataModel && Object.keys(doc.dataModel).length) {
    messages.push({ version: '1.0', updateDataModel: { surfaceId, path: '/', value: doc.dataModel } });
  }
  return messages;
}
