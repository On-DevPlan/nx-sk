// Store 对象的**纯形状层**：版本常量、默认设置、normalize（读边界收口）。
//
// 为什么从 store.ts 拆出来：store.ts 现在是 SQLite facade（loadStore/saveStore/mutateStore），
// 而 db/importer.ts 与 db/repo.ts 都需要同一份 normalize——留在 store.ts 会形成
// store.ts ⇄ db/* 的运行时循环 import。形状层零依赖 facade，谁都能 import。
//
// v15 起**没有「条目模板」**：条目是唯一内容节点，结构就住在条目自己的 entry_fields 行上。
// normalize 只负责 settings / entries / files 的形状收口；旧 store.json 里的 templates 由
// db/import-json.ts 在导入时一次性折成每个条目的结构行（见 legacyTemplateFields）。
import { normalizeDefTree } from '../shared/defTree.ts';
import { normalizeFileRecord, type FileRecord } from './attachments.ts';
import { nowIso } from './ids.ts';
import type { EntryViewMode, Entry as StoreEntry, Namespace as StoreNamespace, Settings as StoreSettings } from '../shared/model.ts';
import { DEFAULT_NAMESPACE_ID, normalizeNamespaceIds } from '../shared/model.ts';

export type { StoreEntry, StoreSettings, StoreNamespace };

/** 默认命名空间 id（唯一权威在 shared/model.ts）。 */
export const DEFAULT_NS_ID = DEFAULT_NAMESPACE_ID;

/** 命名空间清单按 sort 升序、内置在前。 */
export function normalizeNamespaces(raw: unknown): StoreNamespace[] {
  const out: StoreNamespace[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const id = String(d.id || '').trim().slice(0, 120);
    const name = String(d.name || '').trim().slice(0, 60);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id, name,
      builtin: id === DEFAULT_NAMESPACE_ID,
      sort: Number.isFinite(d.sort) ? Number(d.sort) : 0,
      createdAt: (d.createdAt as string | null) || null,
      updatedAt: (d.updatedAt as string | null) || null,
    });
  }
  if (!seen.has(DEFAULT_NAMESPACE_ID)) {
    out.unshift({ id: DEFAULT_NAMESPACE_ID, name: '默认', builtin: true, sort: 0, createdAt: null, updatedAt: null });
  }
  return out.sort((a, b) => Number(a.builtin) - Number(b.builtin) || a.sort - b.sort || a.name.localeCompare(b.name));
}

/**
 * Store 形状版本（只用于旧 store.json 导入的迁移分支）。
 *
 * v1：store.json 时代。
 * v2：密钥模板单字段化。
 * v3：KV 模板标记。
 * v4：分组折成 type='group' 字段。
 * v5（2026-12-06）：条目模板整体退役——导入时模板转成条目的结构行，运行时不认 templates。
 */
export const STORE_VERSION = 5;

/** store 的完整形状（P4 起作为后端共享类型；DB facade 进出都过它）。 */
export interface Store {
  version: number;
  settings: StoreSettings;
  entries: StoreEntry[];
  files: FileRecord[];
  /** v20：命名空间清单（含内置默认空间）。 */
  namespaces?: StoreNamespace[];
  _migration?: Record<string, unknown> | null;
}

/**
 * 条目自身结构行（schema v3 entry_fields）的读取侧形状。
 *
 * v15：行就是结构本身，没有「出身模板」字段；`meta.origin === 'extension'` 标记
 * 由 quickAdd / add-field 自动登记的扩展字段（删除时硬删），其余行移除时只脱离。
 * kind='container' 的行没有值，props 住在 spec 里（layout/title/collapsed/ratios）。
 *
 * v16：字段身份 = 系统哈希 `key` + 用户 `label`（名称）；`hint` 列退役，
 * 描述折成 `meta.comments` 评论数组（见 docs/field-identity-v16.md）。
 */
export interface EntryFieldView {
  id: string;
  /** 系统生成的哈希 key（`f_<sha1>`），全局唯一；用户不可自定义。 */
  key: string;
  /** 用户起的名称（原来是 label，语义不变）。 */
  label: string;
  type: string;
  fill: string | null;
  position: number;
  spec: Record<string, unknown>;
  /** 行级附加信息：detached / origin / comments（评论数组）。 */
  meta: Record<string, unknown>;
  /** v12：field（有值）或 container（无值，props 在 spec）。 */
  kind: 'field' | 'container';
  /** v12：父行的 key；null = 根（正文）。 */
  parent: string | null;
  /** v12：兄弟间的顺序（密集整数）。 */
  sort: number;
}

/** 结构行的评论数组（v16：原 hint 的位置）。唯一实现在 shared/structureTree.ts。 */
export { commentsOf } from '../shared/structureTree.ts';

/**
 * 条目级「脱离」判据（唯一实现）。
 *
 * 移除字段 = 行保留、meta 记 `{"detached":1}`；该条目不再渲染/序列化/计完整度
 * 这个字段，但值仍在 field_data（restore 即回）。
 * 所有读边界（values / serializeEntry / completeness / 台账 / 资源定位）都问这一个函数，
 * 而 writeStore 的存量行恢复**不**过滤它（行必须在，否则下次保存会把它当缺行补回来）。
 */
export function isDetachedField(row: { meta?: Record<string, unknown> } | null | undefined): boolean {
  return row?.meta?.detached === 1 || row?.meta?.detached === true;
}

/** 扩展字段（quickAdd / add-field 自动登记）——移除时硬删，不保留值。 */
export function isExtensionField(row: { meta?: Record<string, unknown> } | null | undefined): boolean {
  return row?.meta?.origin === 'extension';
}

/**
 * v11 退役的字段类型：`ext` —— 旧版「条目扩展」系统字段（存版式与字段排序）。
 * 版式早已搬进 entries.ext 列，类型也不在 FIELD_TYPES 里；历史库里可能有残留行
 * （v11 只删了 key='ext' 的那批，之后 v16 才按条目哈希重命名过的旧行会漏网）。
 *
 * 读边界一律忽略这类行（任务 #129）：不进结构树、不进 values、不进 detachedFields。
 * **行与值仍原样留在库里**——读侧过滤，不静默删除用户数据；writeStore 捕获行时照旧带回。
 */
export const RETIRED_FIELD_TYPES = ['ext'] as const;

export function isRetiredFieldRow(row: { type?: unknown } | null | undefined): boolean {
  return (RETIRED_FIELD_TYPES as readonly string[]).includes(String(row?.type ?? ''));
}

/** 旧版 ext 专属的系统容器（key 固定 `extGroup`，标题「条目扩展」）。 */
export function isLegacyExtGroupRow(
  row: { key?: unknown; kind?: unknown; type?: unknown } | null | undefined,
): boolean {
  return String(row?.key ?? '') === 'extGroup' && (row?.kind === 'container' || row?.type === 'group');
}

/** 归一前的宽松输入（历史脏数据）。 */
interface RawEntry {
  id?: unknown;
  template?: unknown;
  /** 旧 store.json 的字段名，读入时折算成 template。 */
  section?: unknown;
  parent?: unknown;
  sort?: unknown;
  title?: unknown;
  desc?: unknown;
  ext?: unknown;
  viewMode?: unknown;
  /** v20 遗留的单值归属（老 store.json / 迁移前形状）。 */
  namespaceId?: unknown;
  /** v21：命名空间成员列表（默认空间恒含）。 */
  namespaceIds?: unknown;
  tags?: unknown;
  values?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function defaultSettings(): StoreSettings {
  return {
    // v15：新建条目的默认呈现方式；设置页可改。
    defaultViewMode: 'card',
    // 任务 #66：侧边栏目录首次展示默认全部展开（现状观感）；关掉则首次全部收起。
    // 手动展开/收起始终被记住（localStorage），这项只决定「从没选过」的第一次。
    sidebarDefaultExpand: true,
    // status 一次最多列出多少条条目。默认 5：超过 8 条 agent 就开始认错条目。
    entryScopeLimit: 5,
    // 任务 #26：默认关——自动保存是可选偏好，老 store 读一次就补上这个键。
    autoSaveFields: false,
    // 任务 #27：字段历史默认每个字段留最近 50 版；切 time 则按天数裁。
    historyMode: 'count',
    historyCount: 50,
    historyDays: 90,
    // 任务 #139 / #141：「定位复制 / 业务场景复制」默认只给定位符与命令，不附带值的原文 JSON——
    // 值一长就会把要执行的命令淹掉；要看值就打开这个开关（密文字段永远不附带）。
    fieldCopyIncludeJson: false,
    // 任务 #96：按需求定位条目的决策后端。默认关——外发标题/desc 是可选能力，不是必经路径。
    routeBackend: 'off',
    routeBaseUrl: 'https://jevmodel.org',
    routeModel: 'jev-latest',
    // 任务 #104：Jev 的 API key（nx-sk 自己用的凭据）——设置表里固定有这一行，
    // 值是**明文**；空串 = 没配。老库的密文对象由 settings 模块读时转成明文。
    routeApiKey: '',
    // 任务 #105：quick 字段（左贴右答）的大模型连接。默认 openai-compatible +
    // 官方地址 + 一个便宜模型；key 空 = 没配（面板会提示去设置页填）。
    llmProvider: 'openai-compatible',
    llmBaseUrl: '',
    llmModel: '',
    llmApiKey: '',
  };
}

export function emptyStore(_seed = false): Store {
  void _seed;
  return {
    version: STORE_VERSION,
    settings: defaultSettings(),
    entries: [],
    files: [],
    namespaces: normalizeNamespaces([{ id: DEFAULT_NAMESPACE_ID, name: '默认', builtin: true, sort: 0 }]),
  };
}

/** entries.ext 的读入归一：对象原样、字符串尝试 JSON、坏值当 null（读侧另有 sanitize）。 */
function parseExt(raw: unknown): unknown {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeEntry(raw: RawEntry | null | undefined): StoreEntry | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const viewMode: EntryViewMode = raw.viewMode === 'doc' ? 'doc' : raw.viewMode === 'canvas' ? 'canvas' : 'card';
  return {
    id: String(raw.id),
    title: String(raw.title || ''),
    desc: String(raw.desc ?? ''),
    ext: parseExt(raw.ext),
    viewMode,
    // v21：条目可同时属于多个空间；默认空间恒含（隐式全集），其余是自定义空间。
    namespaceIds: normalizeNamespaceIds(raw.namespaceIds ?? raw.namespaceId),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    values: raw.values && typeof raw.values === 'object' ? { ...(raw.values as Record<string, unknown>) } : {},
    parent: raw.parent == null || raw.parent === '' ? null : String(raw.parent),
    sort: Number.isFinite(raw.sort) ? Number(raw.sort) : 0,
    createdAt: (raw.createdAt as string | null) || null,
    updatedAt: (raw.updatedAt as string | null) || null,
  };
}

export function normalize(data: unknown): Store {
  if (!data || typeof data !== 'object') return emptyStore(false);
  const d = data as Partial<Store> & { settings?: Record<string, unknown>; sections?: unknown };
  const rawSettings: Record<string, unknown> = d.settings && typeof d.settings === 'object' ? d.settings as Record<string, unknown> : {};
  const base = emptyStore(false);
  base.version = STORE_VERSION;
  const settings = { ...base.settings, ...rawSettings } as Record<string, unknown>;
  // v15：模板相关设置项与旧名一并退役。
  // navTree 是更早的导航树 JSON，指向 v15 之前的 section id，已无任何读侧；
  // 与 navGroups / navHidden / navOrder 同批清掉，免得旧库每次读出来都带着它。
  // defaultEntry 是已退役的「默认条目」设置（命令一律显式给条目定位，不再回落）。
  for (const key of ['defaultSection', 'defaultTemplate', 'navGroups', 'navHidden', 'navOrder', 'navTree', 'kvSection', 'kvTemplate', 'defaultEntry']) {
    delete settings[key];
  }
  base.settings = settings as unknown as StoreSettings;
  base.entries = (Array.isArray(d.entries) ? d.entries : [])
    .map(normalizeEntry)
    .filter((x): x is StoreEntry => x !== null);
  base.files = (Array.isArray(d.files) ? d.files : []).map(normalizeFileRecord).filter((x): x is FileRecord => x !== null);
  base.namespaces = normalizeNamespaces(d.namespaces);
  const nsIds = new Set(base.namespaces.map((n) => n.id));
  for (const e of base.entries) {
    // 未知空间 id 丢掉（空间被删过 / 脏数据）——默认空间恒留，条目绝不因此消失。
    e.namespaceIds = (e.namespaceIds || []).filter((id) => id === DEFAULT_NAMESPACE_ID || nsIds.has(id));
  }
  return base;
}

/** 旧 store.json 里一条模板的字段字典（导入时一次性用，不进入运行时 Store）。 */
export interface LegacyTemplateFields {
  id: string;
  blank: boolean;
  tags: string[];
  title: string;
  fields: unknown[];
}

const LEGACY_SECRET_KEYS = ['keyValue', 'provider', 'baseUrl', 'model', 'purpose', 'expiresAt', 'quota', 'note'];

function looksLikeObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/**
 * 旧 store.json 的模板字典归一（**仅供 db/import-json.ts 使用**）。
 *
 * 只做「把一个模板折成结构行需要什么」这一件事：分组旧形状折叠、结构树归一、
 * 内置 source 袋补齐。旧密钥模板的 8 字段形状也在这里折成单值密文字段——
 * 与已删除的 runtime 迁移保持同一读侧语义，避免旧库导入后密钥看不出值。
 */
export function legacyTemplateFields(data: unknown): LegacyTemplateFields[] {
  if (!data || typeof data !== 'object') return [];
  const d = data as { templates?: unknown; sections?: unknown };
  const rawList = Array.isArray(d.templates) ? d.templates : Array.isArray(d.sections) ? d.sections : [];
  const out: LegacyTemplateFields[] = [];
  for (const raw of rawList) {
    if (!looksLikeObject(raw) || !raw.id) continue;
    const id = String(raw.id);
    const blank = raw.blank === true || id === '__blank__';
    let fields = Array.isArray(raw.fields) ? raw.fields.map((f) => ({ ...(f as Record<string, unknown>) })) : [];
    // v4：旧 groups[] + field.group 折成 type='group' 字段。
    const groups = Array.isArray(raw.groups) ? (raw.groups as Array<Record<string, unknown>>) : [];
    if (groups.length || fields.some((f) => typeof f.group === 'string')) {
      const declared = new Map<string, string>();
      for (const g of groups) if (g && g.id != null) declared.set(String(g.id), String(g.title || g.id));
      const memberOf = new Map<string, string[]>();
      const plain: Array<Record<string, unknown>> = [];
      for (const f of fields) {
        if (!f || f.key == null) continue;
        const { group, ...rest } = f;
        const gid = group == null ? '' : String(group);
        if (gid) {
          if (!declared.has(gid)) declared.set(gid, gid);
          const list = memberOf.get(gid) || [];
          list.push(String(f.key));
          memberOf.set(gid, list);
        }
        plain.push(rest);
      }
      const groupFields = [...declared.keys()].map((gid) => ({
        key: gid, label: declared.get(gid) || gid, type: 'group', keys: memberOf.get(gid) || [],
      }));
      fields = [...groupFields, ...plain];
    }
    // v1/v2：旧密钥模板的 8 字段 → 单值密文字段（值仍按 value 读）。
    if (id === 'secret') {
      const looksLegacy = fields.some((f) => LEGACY_SECRET_KEYS.includes(String(f.key)))
        && !fields.some((f) => String(f.key) === 'value');
      if (looksLegacy) {
        const source = fields.filter((f) => f.key === 'source' || f.key === 'sourceGroup');
        fields = [{ key: 'value', label: '值', type: 'secret', sensitive: true }, ...source];
      }
    }
    let tree = normalizeDefTree(fields as never) as unknown[];
    if (!blank) tree = ensureBuiltinSource(tree);
    out.push({
      id,
      blank,
      title: String(raw.title || id),
      tags: Array.isArray(raw.tags) ? raw.tags.map(String).filter(Boolean) : [],
      fields: tree,
    });
  }
  return out;
}

/** 与 core/fields/source/builtin.ts 的 ensureSourceBuiltin 同义；形状层不反向依赖 core。 */
function ensureBuiltinSource(fields: unknown[]): unknown[] {
  // v16：内置袋的 key 是固定哈希常量（见 core/fields/source/builtin.ts 的 SOURCE_KEY）；
  // 描述已退役成评论，导入时不补 hint。
  const SOURCE = { key: 'f_f468dff5ba349688', label: '原始资料', type: 'source', fill: 'optional' };
  const out = [...fields];
  if (!out.some((f) => String((f as Record<string, unknown>).key) === SOURCE.key)) out.push({ ...SOURCE });
  return out
    .filter((f) => String((f as Record<string, unknown>).key) !== 'sourceGroup')
    .map((f) => (String((f as Record<string, unknown>).key) === SOURCE.key
      ? { ...(f as Record<string, unknown>), parent: null }
      : f));
}

/** `updatedAt` 默认值（导入/播种用）。 */
export function freshTimestamp(): string {
  return nowIso();
}