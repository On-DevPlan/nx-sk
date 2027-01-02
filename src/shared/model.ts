// 前后端**共用的数据形状**：条目 / 设置 / bootstrap / 附件台账。
//
// 这里是唯一声明点：后端 `core/store.ts` 直接引用（不再自己写第二份），
// 面板从 `shared/model.ts` 取类型。加字段只改这一处，两边同时受编译期约束。
//
// 与 `shared/fields/types.ts` 一样必须保持**零运行时依赖**（只有类型），
// 否则面板会被拖进 fs / crypto。
import type { FieldDef, FieldType } from './fields/types.ts';
import type { TreeNode } from './tree.ts';

/** 条目的呈现方式：card = 卡片/块版式；doc = 整页文档式（v14）；canvas = 画布视图（任务 #87）。 */
export type EntryViewMode = 'card' | 'doc' | 'canvas';

/** 画布上的一条块间链接（任务 #87）：from / to 都是当前条目的结构行 key。 */
export interface CanvasLink {
  id: string;
  from: string;
  to: string;
}

/** 条目自己的画布布局（任务 #87）：节点坐标 + 用户定义的块间链接。 */
export interface CanvasLayout {
  /** 块 key → 画布世界坐标；仅存用户拖动过的节点，其余按结构顺序自动排版。 */
  positions: Record<string, { x: number; y: number }>;
  /** 用户定义的块间链接关系。 */
  links: CanvasLink[];
  /** 摄像机状态（缩放与平移），随条目切换还原。 */
  camera?: { x: number; y: number; scale: number };
}

/** 命名空间（任务 #96）：条目的分类归属。内置默认空间不可重命名/删除。 */
export interface Namespace {
  id: string;
  name: string;
  builtin: boolean;
  sort: number;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 内置默认命名空间的 id（老条目与删空间后的条目统一归这里）。 */
export const DEFAULT_NAMESPACE_ID = 'ns_default';

/**
 * v21：把「这条条目属于哪些命名空间」收口成一份**成员列表**。
 *
 * 口径（任务 #99）：命名空间不是归属，是分类——同一条条目可以同时属于多个空间；
 * 默认空间是**隐式全集**（每个条目天然在默认空间），所以列表第一项恒是默认空间，
 * 其余是自定义空间（去重、保序）。
 *
 * 给的是 v20 时代的单值（`namespace_id`）时，它表示「此前独占的那个空间」——
 * 新口径下条目同时在默认空间与它里面，所以单值也走同一个收口。
 */
export function normalizeNamespaceIds(raw: unknown): string[] {
  const others: string[] = [];
  const push = (v: unknown): void => {
    const id = String(v ?? '').trim();
    if (!id || id === DEFAULT_NAMESPACE_ID || others.includes(id)) return;
    others.push(id);
  };
  if (Array.isArray(raw)) raw.forEach(push);
  else push(raw);
  return [DEFAULT_NAMESPACE_ID, ...others];
}

/**
 * v21：把一个空间**加进**条目的成员列表（默认空间恒含；重复不加）。
 */
export function addNamespaceId(ids: string[] | undefined, nsId: string): string[] {
  const cur = normalizeNamespaceIds(ids);
  const id = String(nsId || '').trim();
  if (!id || cur.includes(id)) return cur;
  return [...cur, id];
}

/**
 * v21：把一个空间**移出**条目的成员列表。
 *
 * 默认空间是隐式全集——**移不出去**（移了也是 no-op）：
 * 这是「默认空间不可减」这条纪律在代码里的落点。
 */
export function removeNamespaceId(ids: string[] | undefined, nsId: string): string[] {
  const cur = normalizeNamespaceIds(ids);
  const id = String(nsId || '').trim();
  if (!id || id === DEFAULT_NAMESPACE_ID) return cur;
  return cur.filter((x) => x !== id);
}

/** 条目。 */
export interface Entry {
  id: string;
  title: string;
  /** v10：一句话说明——给 agent / 人认条目用，不是字段值，不参与完整度。 */
  desc: string;
  /** v21：所属命名空间成员列表（默认空间恒含；同一条条目可同时属于多个空间）。 */
  namespaceIds?: string[];
  /** v11：版式与排序（entries.ext 列）——这一条怎么显示；null = 没有自定义编排。 */
  ext?: unknown;
  /** v14：呈现方式（card / doc / canvas）。旧条目缺省 = card。 */
  viewMode?: EntryViewMode;
  /** 任务 #87：画布视图的布局与链接关系（落在 entries.ext.canvas）。 */
  canvas?: CanvasLayout;
  tags: string[];
  values: Record<string, unknown>;
  /** folders 表：父条目；根节点为 null。 */
  parent?: string | null;
  /** 同级排序（folders.sort）。 */
  sort?: number;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 条目读出去的形状（`core/render.ts` 的唯一序列化出口，面板与 CLI 共用）。 */
export interface SerializedEntry {
  id: string;
  /** v14：条目的呈现方式（card 卡片块 / doc 整页文档 / canvas 画布）。 */
  viewMode?: EntryViewMode;
  /** 任务 #87：画布视图的节点坐标与块间链接关系。 */
  canvas?: CanvasLayout;
  title: string;
  /** v21：所属命名空间成员列表（默认空间恒含；同一条条目可同时属于多个空间）。 */
  namespaceIds?: string[];
  /** v10：一句话说明（旧数据/未设置时为空串）。 */
  desc?: string;
  tags: string[];
  parent?: string | null;
  sort?: number;
  createdAt: string | null;
  updatedAt: string | null;
  completeness: { filled: number; total: number; ratio: number; excluded: number; excludedFilled: number };
  missing: Array<{ key: string; label: string }>;
  excluded: Array<{ key: string; label: string; fill: unknown; fillLabel: unknown }>;
  values: Record<string, unknown>;
  /** v3：条目自身的字段定义（结构行优先，回退空结构）——面板块渲染的唯一依据。 */
  entryFields?: FieldDef[];
  /** 任务 #20：从本条目脱离（meta.detached）的字段清单——「更多 → 恢复已移除字段」弹窗与 restore 入口的依据。 */
  detachedFields?: Array<{ key: string; label: string }>;
  /** v12：条目自己的结构树（摊平 + depth），面板按它渲染正文。 */
  structure?: Array<{
    key: string;
    kind: 'field' | 'container';
    type: string;
    label: string;
    parent: string | null;
    sort: number;
    depth: number;
    props?: Record<string, unknown>;
    /** v16：评论数组（原 hint 的位置）。 */
    comments?: Array<{ id: string; text: string; at?: string }>;
  }>;
  [key: string]: unknown;
}

/** 设置（`store.settings`，也是 `/api/bootstrap` 下发的 settings）。 */
export interface Settings {
  /** v15：新建条目的默认呈现方式（card / doc）；面板快速新建用它。 */
  defaultViewMode?: 'card' | 'doc';
  /** 任务 #66：侧边栏目录树首次展示时父目录是否全部展开（默认是；否 = 首次全部收起）。 */
  sidebarDefaultExpand?: boolean;
  /** 任务 #63：`status` 一次最多列出多少条条目（默认 5，上限 50）。 */
  entryScopeLimit?: number;
  /** 任务 #26：编辑字段后防抖自动保存（默认关；关 = 只走手动保存，行为与之前一致）。 */
  autoSaveFields?: boolean;
  /** 任务 #27：字段历史的保留方式——count=每个字段只留最近 N 版；time=只留最近 N 天。 */
  historyMode?: 'count' | 'time';
  /**
   * 任务 #139 / #141：「定位复制 / 业务场景复制」时是否附带当前值的原文 JSON（默认关）。
   *
   * 默认关的理由：复制文本是给 AI / 终端的一次性消息，多数时候要的是「去哪读」，
   * 不是「值长什么样」；大字段（表格 / 画布）整份 JSON 贴进聊天窗口只会淹没命令。
   * 密文字段无论开不开都不附带原文（见 shared/fieldRef.ts）。
   */
  fieldCopyIncludeJson?: boolean;
  /** 按条数保留时每个字段最多留多少版（默认 50）。 */
  historyCount?: number;
  /** 按时间保留时留最近多少天（默认 90）。 */
  historyDays?: number;
  /**
   * 任务 #96：按需求定位条目的决策后端。
   * off = 关闭（默认，不联网）；heuristic = 本机关键词打分；jev = Jev 决策模型（外发标题 + desc + tag）。
   */
  routeBackend?: 'off' | 'heuristic' | 'jev';
  /** Jev 的 API 根（默认 https://jevmodel.org）；key 存本机库设置表（`route key set`），环境变量 JEVMODEL_API_KEY 可覆盖。 */
  routeBaseUrl?: string;
  /** Jev 的模型名（默认 jev-latest；生产建议钉版本如 jev-1.14.0）。 */
  routeModel?: string;
  /**
   * 任务 #104：Jev 的 API key —— **nx-sk 自己**用的凭据，住在设置表这一行。
   * **明文**，和配置文件里的 token 一样（用户口径「token 在 db 里可以明文呀」）；
   * `setting get` / 面板设置页直接看得见值。空串 = 没配。
   */
  routeApiKey?: string;
  /**
   * 任务 #105：quick 字段（左贴右答）用的大模型平台。
   * `openai-compatible` = OpenAI 官方与一切兼容 `/chat/completions` 的网关；`anthropic` = Anthropic 原生。
   */
  llmProvider?: 'openai-compatible' | 'anthropic';
  /** 大模型的 API 根（空 = 按平台取默认）。 */
  llmBaseUrl?: string;
  /** 模型名（空 = 按平台取默认；不做白名单）。 */
  llmModel?: string;
  /** 大模型的 API key（nx-sk 自己用；**明文**存在设置表；环境变量 NX_SK_LLM_API_KEY 优先）。 */
  llmApiKey?: string;
}

/** 附件台账记录（`store.files` 与 `/api/files` 的条目）。 */
export interface Attachment {
  id: string;
  category: string;
  name: string;
  rel: string;
  originalName?: string;
  ext: string;
  bytes: number;
  sha256: string;
  sourcePath?: string;
  mode: string;
  tags: string[];
  note?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  [k: string]: unknown;
}

/** bootstrap 里的命令条目（面板的命令清单只展示 module / id / usage 等）。 */
export interface BootCommand {
  id: string;
  module: string;
  usage?: string;
  hint?: string;
  /** 面板提示里展示的可复制命令行。 */
  command?: string;
  cli?: string[];
  http?: string;
  [k: string]: unknown;
}

/** `/api/bootstrap` 的响应。 */
export interface Boot {
  app: {
    name: string;
    label: string;
    version: string;
    node: string;
    platform: string;
  };
  home: string;
  storePath: string;
  storePathRaw: string;
  envOverrides: Record<string, string | null>;
  settings: Settings;
  /** 0.43：左侧目录树（条目父子关系）。 */
  tree?: TreeNode[];
  counts: { entries: number; commands: number };
  /** v20：命名空间清单（含内置默认空间；按 sort 升序）。 */
  namespaces?: Namespace[];
  vault?: {
    source?: string;
    keyFile?: string;
    saltFile?: string;
    note?: string;
    [k: string]: unknown;
  } | null;
  fieldTypes: FieldType[];
  fieldTypeLabels: Record<FieldType, string>;
  builtin: { group: string; field: string };
  corrupt?: { to?: string; [k: string]: unknown } | null;
  migration?: {
    from?: number;
    to?: number;
    fieldsBefore?: number;
    fieldsAfter?: number;
    entries?: number;
    snapshot?: string;
    snapshotRaw?: string;
    legacyValuesKept?: number;
    [k: string]: unknown;
  } | null;
  commands: BootCommand[];
}

/** 面板只持久化的「选择」（见 store.tsx 的 DEFAULT_UI）。 */
export interface UiState {
  view: string;
  entry: string;
  q: string;
  mask: boolean;
  [k: string]: unknown;
}

