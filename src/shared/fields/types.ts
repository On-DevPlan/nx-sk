// 字段类型的**唯一词汇表**。
//
// 这里是加一种字段类型时**必须**改的第一处；漏改其它地方由 tsc 兜住。
// 一个类型 = **三层同名目录**（约定与理由见 docs/field-architecture.md）：
//   - 规格（本层）：`src/shared/fields/<type>/`：`manifest.ts`（标签/描述/场景/读命令/推断 detector）
//     + `description.generated.ts`（手册长描述，`pnpm run gen:describe` 生成），中央 `spec.ts` 只做机械聚合；
//   - 后端行为：`src/core/fields/<type>/index.ts` 用 `defineBehavior(type, overrides)` 导出 `{behavior, seal}`，
//     注册表在 `src/core/fields/registry.ts` 从各类型机械聚合 `FIELD_BEHAVIOR` / `FIELD_SEAL`；
//   - 面板控件：`src/web/frontend/components/fields/<type>/index.tsx` + `manifest.tsx`（Control/doc/caps/glyph），
//     中央 `uiManifest.ts` 装配 `FIELD_UI`，`fields/index.ts` 与 `doc.ts` 从它机械派生。
//
// 本文件必须保持**零依赖**：浏览器会打包 `src/shared/**`（见 tsconfig.web.json），
// 一旦 import 了 fs/crypto，面板就构建不出来。所以这里只有类型与常量。

/** 字段类型清单。**顺序是可见行为的一部分**（bootstrap 原样下发，面板下拉框照此排序）。 */
export const FIELD_TYPES = [
  'text', 'textarea', 'number', 'date', 'month', 'bool', 'select', 'tags',
  'entrylist', 'table', 'source', 'secret', 'file', 'md', 'shortcut', 'reference',
  'grill', 'artifact', 'quick', 'dbdesign', 'mindmap', 'visualize', 'svg-hub', 'html-hub',
  'rive', 'blender',
] as const;

import type { BinaryAssetDoc } from '../binary-asset.ts';
import type { HubStyleLink } from '../hub-link.ts';

export type FieldType = (typeof FIELD_TYPES)[number];

/** 新建空块 / 未知类型兜底用的类型。**不要**在别处再写一次字面量 `'text'`。 */
export const DEFAULT_FIELD_TYPE: FieldType = 'text';

/**
 * 字段类型的旧名 → 现名（零依赖，前后端共用）。
 *
 * `debug` 是「资源引用」字段的历史 id（任务 #18/#21）：语义是**引用资源定位**，
 * 并不持有原始文件，名字却容易被当成调试工具。#124 起改名 `reference`。
 * 老 store / 老脚本 / 老文档里仍会有 `type: 'debug'`，读边界一律经这里收口，
 * 不落库、不改磁盘数据：老字段照常渲染、照常读写，只是下发/新建一律用新名。
 */
export function canonicalFieldType(type: unknown): FieldType {
  const s = String(type ?? '').trim();
  if (s === 'debug') return 'reference';
  // dbdesign 的等价写法（任务原文叫它 db-design）：写成 --type db-design 也能建出来。
  if (s === 'db-design' || s === 'db_design' || s === 'dbDesign') return 'dbdesign';
  // mindmap 的等价写法：--type mind-map / mind_map / mindMap 也收口到 mindmap。
  if (s === 'mind-map' || s === 'mind_map' || s === 'mindMap') return 'mindmap';
  // hub 两种字段：--type htmlhub / html_hub / htmlHub 都收口到 html-hub（svg-hub 同理）。
  if (s === 'htmlhub' || s === 'html_hub' || s === 'htmlHub') return 'html-hub';
  if (s === 'svghub' || s === 'svg_hub' || s === 'svgHub') return 'svg-hub';
  // 未知类型原样返回：behaviorOf / controlOf 等查表处统一兜底到 text，
  // 在这里提前改写成 text 只会让「脏类型」与真 text 在台账里无法区分。
  return s as FieldType;
}


export type FillPolicy = 'normal' | 'optional' | 'avoid';

/**
 * 结构清单（entrylist）的一列。
 *
 * 注意：这是**值的列定义**（和 table 的 columns 同层），不是条目结构行里的字段身份；
 * 列 key 是数据形状的一部分，仍然允许用户起英文 key + 中文 label。
 */
export interface SubFieldDef {
  key: string;
  label: string;
  sensitive?: boolean;
  hint?: string;
}

/** 表格列的定义形态（单元格类型见表 `TableCellType`）。 */
export interface TableColumnDef {
  key: string;
  label: string;
  type?: string;
  formula?: string;
  computed?: boolean;
  options?: string[];
  sensitive?: boolean;
  total?: string;
  width?: number | null;
  align?: string;
  precision?: number | null;
  unit?: string;
  hint?: string;
  default?: unknown;
}

export interface TableTotal {
  label: string;
  agg?: Record<string, string>;
  expr?: string;
  unit?: string;
  precision?: number | string;
}

/** 可作表格列的标量类型（顺序见 shared/fields/table/ 的 TABLE_CELL_TYPES）。 */
export type TableCellType = 'text' | 'textarea' | 'number' | 'bool' | 'select' | 'date' | 'month' | 'tags';

/** 表格值：自描述文档。 */
export interface TableDoc {
  v?: number;
  columns?: TableColumnDef[];
  rows: Record<string, unknown>[];
  totals?: TableTotal[];
  summary?: boolean;
}

/** 原始资料袋里的一项（任务 #192：只有任务 task 与附件 file 两种区块；老 text/url 读入归一成 task）。
 *  text 是任务正文（markdown，命令任务带 nx-sk 前缀），fileId 是附件的附件库 id；ackAt 是入袋回执（两者都有）；
 *  status：任务 draft/pending/done/failed/deleted，附件 pending/done/deleted；doneAt 随任务完成写入；
 *  files 是任务携带的附件条目 id。 */
export interface SourceItem {
  kind: 'task' | 'file';
  name?: string;
  text?: string; fileId?: string; id?: string; addedAt?: string; ackAt?: string; status?: string;
  result?: string; executedAt?: string; deletedAt?: string; doneAt?: string; files?: string[];
  mapped?: string[];
  [k: string]: unknown;
}

// ---------------------------------------------------------------------------
// shortcut（快捷键分组）
//
// 为什么不是「一串字符串」：快捷键是一条一条的**条目**，每条要带条件（什么时候生效）
// 和一句人话说明；分组是读者找东西的目录。结构：组(group) → 条目(shortcut) → 按键(combo)。
// `combo` 存的是 `KeyboardEvent.code`（物理键位），不是 `key`——`key` 会被布局/输入法改写。
// ---------------------------------------------------------------------------

/** 组合键里的一次按键。`code` 是 KeyboardEvent.code，`label` 是展示名（Ctrl / R）。 */
export interface ShortcutStroke {
  code: string;
  label: string;
  isModifier?: boolean;
}

/** 一条快捷键。 */
export interface ShortcutItem {
  id: string;
  combo: ShortcutStroke[];
  description: string;
  /** 生效条件（例如「在编辑器里」「全局」）；空表示全局。 */
  condition?: string;
  createdAt?: number;
}

/** 一组快捷键（面板左侧的目录项）。 */
export interface ShortcutGroup {
  id: string;
  name: string;
  shortcuts: ShortcutItem[];
  createdAt?: number;
  updatedAt?: number;
}

/**
 * 字段评论（v16）：原来 `hint`（一句描述）的位置。
 *
 * 为什么是评论而不是描述列：描述只有一句、改一次就覆盖，说不清「谁在什么时候
 * 为什么这么定」；评论是追加的、带时间的，像 Notion 块下面的批注。
 * 存储：结构行 `meta.comments`（数组），不占列。
 */
export interface FieldComment {
  id: string;
  text: string;
  at?: string;
}

/**
 * v16：字段身份只有两样东西——
 *   · `key`：系统生成的哈希串（全局唯一，用户不定义、不改）；
 *   · `label`：用户起的名称（这一格是什么意思）。
 * 原来的「字段 key + 显示名 label + 描述 hint」三轨收敛成两样：key 不再是用户输入，
 * hint 退役成评论（结构行 meta.comments，见 docs/field-identity-v16.md）。
 */
interface FieldDefBase {
  /** 系统生成的哈希 key（`f_<sha1>`），全局唯一；用户不可自定义。 */
  key: string;
  /** 用户起的名称（就是原来的 label；同一条目内重名写入会报冲突）。 */
  label: string;
  type: FieldType;
  // v13：字段不再带 `group`——层级是结构树里的 parent/sort，容器行
  // （kind='container'）只是有子节点的行，不是字段类型。
  sensitive?: boolean;
  fill?: FillPolicy;
  /** 读路径（core/render）按 fill 附加的人读标签；存储里不落这个键。 */
  fillLabel?: string;
  maxItems?: number;
  /** v3 模板默认值：sync 补行 / 新建条目时，该键没给值就落这个（JSON 语义值）。 */
  defaultValue?: unknown;
  /** 任务 #20：读路径按条目结构行附加的出身标记（true=快速写入自动登记的扩展字段）；存储里不落这个键。 */
  extension?: boolean;
}

/** 标量 / 富内容字段：值是一个标量或字符串数组。 */
export interface ScalarFieldDef extends FieldDefBase {
  type: 'text' | 'textarea' | 'number' | 'date' | 'month' | 'bool' | 'select' | 'tags' | 'source' | 'shortcut' | 'secret' | 'file' | 'md';
  options?: string[];
}

export interface EntryListFieldDef extends FieldDefBase {
  type: 'entrylist';
  fields: SubFieldDef[];
}

export interface TableFieldDef extends FieldDefBase {
  type: 'table';
  columns?: TableColumnDef[];
  totals?: TableTotal[];
  summary?: boolean;
  maxRows?: number;
}

/**
 * reference（资源引用）：值 = 资源定位符数组，见 shared/locator.ts 与 shared/ref.ts。
 * 定位符两类：内部 `nx-sk://entry|field|file/…`（可解析到条目/字段/附件），
 * 外部 `http://` / `https://` / `file://` URL（不持有原始文件，只引用其位置）。
 * 引用本身不敏感（sensitive=false），被引用的内容才可能敏感。
 */
export interface ReferenceFieldDef extends FieldDefBase {
  type: 'reference';
}

/** 引用字段的存储形状（自描述文档，与 table 的 TableDoc 同一条纪律）。 */
export interface RefDoc {
  v: number;
  refs: string[];
  /** coerce 时被丢弃的非法引用（原文），只在这次写入产生；空数组时不落这个键。 */
  warnings?: string[];
}

// ---------------------------------------------------------------------------
// artifact（AI 回答的字段化呈现）
//
// 一份 artifact = 一段可读的元信息 + 一组有类型的 block。block 的形状刻意宽松：
// 每种 type 自己约定 props，前端注册表负责渲染；未知 type 统一降级成文本。
// 这样 agent 只要产出 JSON，新增字段只加前端 renderer，不需要动存储层。
// ---------------------------------------------------------------------------

export interface ArtifactBlock {
  /** 渲染器类型（heading / metrics / table / timeline …） */
  type: string;
  /** 稳定 id：锚点、深链、测试定位共用 */
  id: string;
  /** 其余 props 由各 renderer 自己约定 */
  [k: string]: unknown;
}

export interface ArtifactFieldDef extends FieldDefBase {
  type: 'artifact';
}

// ---------------------------------------------------------------------------
// quick（快速响应）
//
// 一台小工作台：左边贴一段原文，右边按用户自己的提示词流式出答案。
// 值里同时装「当前这一轮」与「已完成的历史」——历史不是另一张表，
// 它就是同一个值里的 turns 数组，导出/搬库/看历史都只有一份真相。
//
// 提示词模板用 `{{input}}`（别名 `{{text}}` / `{{正文}}`）占位；
// 没有占位符时正文接在模板后面（见 shared/fields/quick/index.ts 的 renderPromptTemplate）。
// ---------------------------------------------------------------------------

export type QuickStatus = 'idle' | 'streaming' | 'done' | 'error';

/** 一轮已完成的问答（历史里的一项）。 */
export interface QuickTurn {
  id: string;
  /** 左侧粘进来的原文。 */
  input: string;
  /** 右侧流式输出的结果。 */
  output: string;
  status: QuickStatus;
  /** 这一轮真正发出去的提示词（模板渲染后的全文）——回看时能解释「为什么得到这个答案」。 */
  prompt?: string;
  provider?: string;
  model?: string;
  /** 失败原因（status='error' 时给用户看）。 */
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  /** 用户评审 N20：手动「固定为版本」的轮次（与自动记入历史区分，不重复追加）。 */
  pinned?: boolean;
}

/** quick 字段的完整值。 */
export interface QuickDoc {
  v: 1;
  schema: 'nx-sk/quick@1';
  /** 提示词模板（用户自己定义；空 = 直接把正文发出去）。 */
  prompt: string;
  /** 当前这一轮的输入（面板草稿）。 */
  input: string;
  /** 当前这一轮的输出（流式中/已完成）。 */
  output: string;
  status: QuickStatus;
  /** 已完成的历史轮次（最新的在最后）。 */
  turns: QuickTurn[];
  /** 当前这一轮的错误（status='error' 时）。 */
  error?: string;
  provider?: string;
  model?: string;
  updatedAt?: string;
}

export interface QuickFieldDef extends FieldDefBase {
  type: 'quick';
  /** 默认提示词模板（新建这个字段时的种子；之后值里的 prompt 才是真相）。 */
  prompt?: string;
}

export interface ArtifactDoc {
  v?: number;
  kicker?: string;
  title?: string;
  summary?: string;
  updated?: string;
  source?: string;
  tags?: string[];
  fields: ArtifactBlock[];
}

// ---------------------------------------------------------------------------
// dbdesign（数据库设计画布）
//
// 值 = 一张设计图：表（画布坐标 + 列）、列上的外键引用、挂在表/列上的评论。
// 关系由列的 `ref` 派生（不另存边表），评论是追加的（AI 读它来修图）。
// 纯函数与 DDL 导出在 shared/fields/dbdesign/index.ts。
// ---------------------------------------------------------------------------

/** 支持导出的建表语句方言。 */
export type DbDesignDialect = 'postgresql' | 'mysql';

/** 一列（含主键 / 非空 / 唯一 / 默认值 / 外键引用 / 列注释）。 */
export interface DbDesignColumn {
  /** 图内稳定 id（外键与评论都指向它；改列名不动 id）。 */
  id: string;
  name: string;
  /** 类型文本原样存（`bigint` / `varchar(100)` / `jsonb`）；不做类型映射。 */
  type: string;
  pk?: boolean;
  nullable?: boolean;
  unique?: boolean;
  default?: string;
  /** 列注释（会导出成 COMMENT ON COLUMN / MySQL 的 COMMENT）。 */
  comment?: string;
  /** 外键：引用哪张表的哪一列（都是 id）。 */
  ref?: DbDesignRef;
}

/**
 * 外键引用（任务 #137 起带级联动作）。
 *
 * `onDelete` / `onUpdate` 存**大写关键字**（`CASCADE` / `SET NULL` / `RESTRICT` / `NO ACTION`），
 * 由 SQL 识别或检查器写入，导出时原样拼回 `ON DELETE …`。留空 = 数据库默认行为，不写。
 */
export interface DbDesignRef {
  table: string;
  column: string;
  onDelete?: string;
  onUpdate?: string;
}

/** 一张表（画布位置 + 列）。 */
export interface DbDesignTable {
  id: string;
  name: string;
  /** 画布坐标（左上角）；拖动会写回值，AI 写进来的图打开就在原处。 */
  x: number;
  y: number;
  columns: DbDesignColumn[];
  /**
   * 复合唯一约束（任务 #138）：每项是一组列名（2 列以上）。
   *
   * 单列唯一用列的 `unique` 表达；这里只放**多列**联合唯一——关联表常见的
   * `UNIQUE (doc_id, chunk_id)` 用列上的标记写不出来，而上一版只能在评论里写「手工补」。
   */
  uniqueKeys?: string[][];
  /** 表注释（导出成 COMMENT ON TABLE / MySQL 表选项）。 */
  comment?: string;
  /** 表头配色（可选；只影响画布观感）。 */
  color?: string;
}

/** 一条评论：挂在表上（只给 tableId）或列上（tableId + columnId）。 */
export interface DbDesignNote {
  id: string;
  text: string;
  tableId?: string;
  columnId?: string;
  at?: string;
}

/** 评论来源（任务 #143）：用户写在 `notes`，AI 生成的写在 `aiNotes`，两个 JSON 字段互不混放。 */
export type DbDesignNoteKind = 'user' | 'ai';

/** dbdesign 字段的完整值。 */
export interface DbDesignDoc {
  v: 1;
  schema: 'nx-sk/dbdesign@1';
  dialect: DbDesignDialect;
  title?: string;
  tables: DbDesignTable[];
  /** 用户写的评论（「要求」，AI 读它改图；优先级最高）。 */
  notes: DbDesignNote[];
  /** AI 生成的评论（改完留痕 / 说明；单独一个 JSON 字段，不与用户评论混放）。 */
  aiNotes: DbDesignNote[];
  updatedAt?: string;
}

export interface DbDesignFieldDef extends FieldDefBase {
  type: 'dbdesign';
  /** 新建这个字段时的默认方言（之后值里的 dialect 才是真相）。 */
  dialect?: DbDesignDialect;
}


// ---------------------------------------------------------------------------
// mindmap（思维导图）
//
// 值是一份自描述 JSON：根节点 +（可选的）箭头 / 摘要，节点树沿用 Mind Elixir 的
// NodeObj 形状（topic / id / children / note / tags / hyperLink ...）。面板把 Mind Elixir
// 的 getData() 原样写回，CLI / AI 则用 `mindmap import --markdown` 从 Markdown 大纲导入、
// 用 `mindmap export` 还原成 Markdown——一份值同时服务画布编辑与纯文本互转。
// ---------------------------------------------------------------------------

/** 思维导图节点：与 Mind Elixir NodeObj 兼容的宽松形状（未知扩展键原样保留）。 */
export interface MindMapNode {
  id: string;
  topic: string;
  children?: MindMapNode[];
  expanded?: boolean;
  direction?: 0 | 1 | 2 | 3;
  note?: string;
  tags?: unknown[];
  icons?: string[];
  hyperLink?: string;
  style?: Record<string, unknown>;
  image?: Record<string, unknown>;
  branchColor?: string;
  metadata?: unknown;
  [k: string]: unknown;
}

/** mindmap 字段的完整值。 */
export interface MindMapDoc {
  v: 1;
  schema: 'nx-sk/mindmap@1';
  title?: string;
  /** 根节点（Mind Elixir 的 nodeData）。 */
  nodeData: MindMapNode;
  /** Mind Elixir 的箭头 / 摘要（可选，原样透传）。 */
  arrows?: unknown[];
  summaries?: unknown[];
  /** 0 LEFT / 1 RIGHT / 2 SIDE / 3 DOWN。 */
  direction?: 0 | 1 | 2 | 3;
  updatedAt?: string;
}

export interface MindMapFieldDef extends FieldDefBase {
  type: 'mindmap';
  /** 新建这个字段时的默认布局方向（之后值里的 direction 才是真相）。 */
  direction?: 0 | 1 | 2 | 3;
}

// ---------------------------------------------------------------------------
// visualize（可视化卡片）
//
// 值 = 一段自描述 JSON：卡片片段（html）+ 标题摘要。片段是 MiniMax visualize 那种
// 「<style> + 标记 + <script>」的写法，画在面板的 opaque-origin 沙箱 iframe 里；
// 片段里也可以写 <iframe src="https://…"> 内嵌一个 https 网页（继承 opaque origin，
// http / 本机地址被 CSP 拦下，见 shared/fields/visualize/index.ts 的 VISUALIZE_CSP）。
//
// 与 artifact 的分工（两者不是一回事）：
//   · artifact  = 受约束 JSON → 前端注册表里的固定 renderer，模型写不出 HTML；
//   · visualize = 模型写一段 HTML/CSS/JS，沙箱里跑，能交互、能自由布局。
//
// 后端只做形状归一：不解析 HTML、不执行任何代码（执行只发生在面板的沙箱里）。
// ---------------------------------------------------------------------------

/** visualize 值的完整形状。 */
export interface VisualizeDoc {
  v: 1;
  schema: 'nx-sk/visualize@1';
  title?: string;
  summary?: string;
  /** 卡片片段：<style>（可选）+ 标记 + <script>（可选）。 */
  html: string;
  /** 卡片自己的状态（minimax.setWidgetState 的载体）：滑块位置、选中的项等。 */
  state?: unknown;
  updatedAt?: string;
}

// ---------------------------------------------------------------------------
// svg-hub / html-hub（演示库：多演示 · 多风格 · 编辑历史）
// 同值模型 HubDoc：演示 → 风格；html-hub 演示带演示级 data: long-data:<id>（一张入口卡片一条，装全部风格的 slots + 历史）；另支持文件链接 link。
// ---------------------------------------------------------------------------

/** hub 里一次保存的历史快照（只保留最近 5 条）。 */
export interface HubHistoryEntry {
  id: string;
  at: string;
  /** 保存前各槽位的完整源码（key = 槽位名）。 */
  slots: Record<string, string>;
}

/** hub 里的一套风格（一个演示可并存多套实现做对比）。 */
export interface HubStyle {
  name: string;
  desc?: string;
  /** 各槽位源码：html-hub = html/css/js；svg-hub = svg/css/js。 */
  slots: Record<string, string>;
  /** 文件链接模式（仅 html-hub）：有它 = 源码从本地文件组加载；没有 = 内联 slots 模式。 */
  link?: HubStyleLink;
  /** 编辑历史（最新在前，最多 5 条）。 */
  history: HubHistoryEntry[];
  /** 紧凑值里的历史条数（hydrate 后以 history.length 为准）；data/sig 为 v17 第一版按风格分片的存量遗留。 */
  historyCount?: number;
  data?: string;
  sig?: string;
  createdAt?: string;
  updatedAt?: string;
}
/** hub 里的一个演示（一个场景，如「登录按钮」）＝ 画廊里的一张入口卡片。 */
export interface HubDemo {
  id: string;
  /** 演示名（唯一，用于定位）。 */
  name: string;
  label?: string;
  desc?: string;
  tags: string[];
  /** 面板默认预览哪套风格。 */
  activeStyle?: string;
  styles: HubStyle[];
  /** html-hub：这张入口卡片（演示）的整条内容在 field_data_long 的定位 `long-data:<id>`（value = 全部风格的 slots + 历史）。 */
  data?: string;
  /** 紧凑值里的内容指纹（整张卡片 payload 的 sha1 前 12 位；内容变了字段历史才感知）。 */
  sig?: string;
  updatedAt?: string;
}

/** hub 字段的完整值。 */
export interface HubDoc {
  v: 1;
  schema: 'nx-sk/svg-hub@1' | 'nx-sk/html-hub@1';
  title?: string;
  summary?: string;
  demos: HubDemo[];
  updatedAt?: string;
}

export interface SvgHubFieldDef extends FieldDefBase {
  type: 'svg-hub';
}

export interface HtmlHubFieldDef extends FieldDefBase {
  type: 'html-hub';
}

export interface RiveFieldDef extends FieldDefBase {
  type: 'rive';
}

export interface BlenderFieldDef extends FieldDefBase {
  type: 'blender';
}

// ---------------------------------------------------------------------------
// 字段自描述（任务 #169）：每个字段实现类在代码层面自带短描述 + 长描述 + 子命令。
//
// 「字段的抽象父类接口」= FieldDescribe。长描述取自随包手册 B 序列对应篇；
// 没有独立 B 篇的标量字段取自 scripts/field-long-descriptions.mjs 的完整手册
// （scripts/gen-field-describe.mjs 生成到各类型 shared/fields/<type>/description.generated.ts），
// 由该类型 manifest.ts 组装进 FieldSpec；所以 agent 想确认某个字段的定位时，
// 只需 `nx-sk field describe <类型>`。
//
// 长度口径（任务 #170 反馈收紧）：短描述是一段话定位（不是一两个词），
// 长描述是分小节的完整手册（不是一句话）；最低门槛见 core/fields/registry.ts 的 DESCRIBE_MIN。
// ---------------------------------------------------------------------------

/** 字段专属的 CLI 子命令（`cli` 是命令路径，如 `entry table`；没有专属命令给空数组）。 */
export interface FieldSubcommand {
  cli: string;
  summary: string;
}

/** 字段自描述：短描述（一段话定位）+ 长描述（分小节的完整手册）+ 子命令。 */
export interface FieldDescribe {
  /** 短描述：一段话说清这个字段放什么、值什么形状、和相邻类型差在哪（field list / field describe 共用）。 */
  short: string;
  /** 长描述：完整手册（B 序列对应篇，或标量字段的 scripts/field-long-descriptions.mjs；至少一个 `##` 小节）。 */
  long: string;
  /** 这个字段专属的 CLI 子命令（没有则空数组）。 */
  subcommands: FieldSubcommand[];
}

/**
 * 一个字段类型的**规格 manifest**（字段架构评审 N01）。
 *
 * 每类型自己的目录里声明一份（`src/shared/fields/<type>/manifest.ts`），只写这个
 * 类型独有的知识：标签 / 自描述短文本与子命令 / 长描述（生成物）/ 业务场景 / 专用读命令 /
 * 类型推断 detector。中央只在 `shared/fields/spec.ts` 做机械聚合（`Record<FieldType, FieldSpec>`），
 * 不再维护按类型分支的中央大表。
 */
export interface FieldSpec {
  type: FieldType;
  /** 面板下拉框的人读标签（渲染成「图文（可贴图）（md）」）。 */
  label: string;
  /** 短描述：一段话定位（放什么 / 值形状 / 与相邻字段边界）。 */
  short: string;
  /** 长描述：完整手册（分小节，至少一个 `##`）。 */
  long: string;
  /** 这个字段专属的 CLI 子命令（没有则空数组）。 */
  subcommands: FieldSubcommand[];
  /** 「业务场景复制」的字段类型实现；null = 走通用写回口径。 */
  scenario: ((ctx: any) => { locator: string; info: string[] } | null) | null;
  /** 专用读命令构造器（比通用 resource resolve 读得更好时提供）；null = 走通用解析。 */
  getCommand: ((ctx: { entryId: string; key: string }) => string) | null;
  /** 新键类型推断 detector：命中返回 true；text 是兜底（永远命中）。 */
  detect: ((raw: unknown) => boolean) | null;
  /** detector 优先级，小的先跑；同 rank 按 FIELD_TYPES 顺序。 */
  detectRank?: number;
  /** 是否是「值就是一个字符串/数字/布尔」的标量类型（可安全自动改建成 secret）。 */
  scalar?: boolean;
}

export interface VisualizeFieldDef extends FieldDefBase {
  type: 'visualize';
}

// ---------------------------------------------------------------------------
// grill（Grill & Ack）
//
// AI 写问题、用户逐条回答，再把 ack 写回同一份 JSON。字段值不是另一张表，
// 因此问题、答案、备注、确认状态不会在条目和字段之间两处漂移。
// ---------------------------------------------------------------------------

/** 一个问题可以怎么答。 */
export type GrillQuestionKind = 'single' | 'multi' | 'text' | 'confirm';

/** 单选/多选的候选项；recommended 只是 AI 的建议，不代替用户选择。 */
export interface GrillOption {
  value: string;
  label: string;
  detail?: string;
  recommended?: boolean;
}

export type GrillAnswer = string | string[] | boolean | null;

/** 一条待确认问题。 */
export interface GrillQuestion {
  id: string;
  kind: GrillQuestionKind;
  title: string;
  detail?: string;
  required: boolean;
  options: GrillOption[];
  placeholder?: string;
  answer: GrillAnswer;
  /** 用户对这条的补充说明 / 否定理由；比单纯不选更有信息。 */
  note: string;
}

/** 用户确认后的回执；回答问题本身不会自动生成它。 */
export interface GrillAck {
  status: 'pending' | 'acknowledged';
  at?: string;
  by?: string;
  answered?: number;
  total?: number;
}

/** grill 字段的完整值。 */
export interface GrillDoc {
  v: 1;
  schema: 'nx-sk/grill@1';
  title: string;
  intro: string;
  /** AI 引用的用户原话；让用户在表单里看得到自己在确认什么。 */
  prompt: string;
  questions: GrillQuestion[];
  freeform: string;
  ack: GrillAck;
}

export interface GrillFieldDef extends FieldDefBase {
  type: 'grill';
}

/**
 * 容器（v13）：**不是字段类型**，是结构树里「有子节点的行」。
 *
 * 它没有值、不进完整度、不进字段类型注册表；`props` 决定子块怎么排：
 *   stack（缺省，纵向，可带标题/折叠） / row（并列成列，ratios 为各列比例）。
 * 字段行与容器行共用同一套 parent / sort——归属与顺序只有这一份。
 */
export interface ContainerDef extends Omit<FieldDefBase, 'type'> {
  type: 'container';
  kind: 'container';
  props?: {
    layout?: 'stack' | 'row';
    title?: string;
    collapsed?: boolean;
    ratios?: number[];
    [k: string]: unknown;
  };
}

/** 模板字典的一项：字段定义，或一个容器行。 */
export type FieldDef = ScalarFieldDef | EntryListFieldDef | TableFieldDef | ReferenceFieldDef | GrillFieldDef | ArtifactFieldDef | QuickFieldDef | DbDesignFieldDef | MindMapFieldDef | VisualizeFieldDef | SvgHubFieldDef | HtmlHubFieldDef | RiveFieldDef | BlenderFieldDef | ContainerDef;

/** 字段值的宽松联合：历史数据与导入包可能带各种形态，读取侧必须照单全收。 */
export type FieldValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | string[]
  | Record<string, unknown>[]
  | TableDoc
  | RefDoc
  | GrillDoc
  | ArtifactDoc
  | QuickDoc
  | DbDesignDoc
  | MindMapDoc
  | VisualizeDoc
  | HubDoc
  | BinaryAssetDoc
  | ShortcutGroup[]
  | SourceItem[];

export interface RevealOptions {
  mask?: boolean;
  decrypt?: (blob: unknown) => string;
}

export interface FormatContext {
  files?: Record<string, { name?: string; path?: string }>;
  entryFields?: Record<string, SubFieldDef[]>;
  tables?: Record<string, unknown>;
}

export interface RefsOptions {
  /**
   * 是否把原始资料袋里 `kind: 'text'` 正文内嵌的图片也算引用。
   * 导出打包要算（否则包里的记录成了没图的文字）；附件中心的「谁引用了它」不算（既有行为）。
   */
  sourceTextImages?: boolean;
}

/**
 * 写入时把敏感值封装成密文的上下文。
 *
 * 这个钩子**必须碰 vault 密钥**，所以类型放 `shared`、实现只放 `core`：
 * 通用标量封装在 `core/fields/seal-common.ts`，按类型的封装在 `core/fields/<type>/seal.ts`。
 * `template / def / raw / current` 都是历史数据的宽松形态（JSON），实现内部自行收窄。
 */
export interface SealContext {
  /** v15：条目模板已退役；保留可选字段只为旧调用点兼容。 */
  template?: any;
  def: any;
  raw: any;
  current: any;
}

export type SealHook = (ctx: SealContext) => Promise<unknown>;

/**
 * 一种字段类型在后端的**全部行为**。
 *
 * 八个钩子都是必需的：加一种类型时少写任何一个，`Record<FieldType, FieldBehavior>`
 * 的赋值就会让 `tsc -b` 报错（见 docs/design-intent.md「编译期兜底」）。
 * 生命周期与失败语义见 docs/design-intent.md，不要在调用点另写 `if (type === …)`。
 */
export interface FieldBehavior {
  /** 字段自描述（短描述 / 长描述 / 专属子命令）——每个字段实现类必须提供。 */
  readonly describe: FieldDescribe;
  /** 能否作为表格列类型（`TABLE_CELL_TYPES` 的成员判据）。 */
  readonly cell: boolean;
  /** 字段定义校验/规范化：就地补 `def`，非法定义直接抛（templates 写入路径）。 */
  normalizeDef(raw: any, def: any): void;
  /** 写入归一：CLI/面板传进来的原始值 → 落盘形状。 */
  coerce(def: any, raw: any): unknown;
  /** 落盘值 → 读出去的形状（含清单类子值的密文展示）。 */
  reveal(def: any, raw: any, opts: RevealOptions): unknown;
  /** 这个值引用了哪些附件 id。 */
  refs(def: any, value: any, opts?: RefsOptions): string[];
  /** 导入时把附件 id 重映射到目标库。 */
  remap(def: any, value: any, idMap: Map<string, string>): unknown;
  /** 人读渲染：返回若干行；`null` = 交给通用的标量/数组兜底。 */
  format(def: any, value: any, ctx: FormatContext): string[] | null;
  /** 顶层字段是否按密文处理。 */
  sensitive(def: any): boolean;
  /** 清单类字段的列（密文子值的判据）；标量字段返回空数组。 */
  subFields(def: any): SubFieldDef[];
}

