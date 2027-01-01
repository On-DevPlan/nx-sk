// 「dsh 全局任务」提示词（任务 #215）：左侧栏底部的 dsh 工具页收集「任务正文 + 配置字段」，
// 拼成一段可直接交给 DSH 会话的提示词。
//
// 为什么放在 shared/：页面只负责收集，拼提示词是**纯函数**——浏览器与单测共用一份，
// 文本口径改了测试立刻能发现；不把长字符串散在 JSX 里。
//
// 三种场景（与页面上的模式标签一一对应）：
//   · tree   条目目录结构：AI 用 `nx-sk entry move` / `entry move-many` 整理父子与同级顺序；
//   · env    nx-sk 全局设置与环境变量：`setting set` 改库内设置；NX_SK_* 是进程级的，只给改法；
//   · custom 自由任务：带上下文与纪律，怎么做写在任务正文里。
//
// 两条硬纪律（评审点名）：
//   1. **凭据不进提示词**：设置表里的 routeApiKey / llmApiKey 是明文凭据（任务 #104/#105），
//      提示词只带白名单里的非凭据设置项，凭据一个字都不附（见 DSH_SAFE_SETTING_KEYS）。
//   2. **目录树有上限**：几千条条目会让提示词失去可读性，只带前 DSH_TREE_LIMIT 条，
//      其余让 agent 自己用 `nx-sk entry tree --json` 读全量。
//
// 本文件零依赖（浏览器与 Node 共用）：只做字符串拼接，不做 IO。
import type { TreeNode } from './tree.ts';
import type { Settings } from './model.ts';

/** dsh 全局任务的三种场景。 */
export type DshGlobalMode = 'tree' | 'env' | 'custom';

/** 配置字段的一行（键 / 值，与条目里的字段同一个心智：可增删、可留空）。 */
export interface DshConfigField {
  key: string;
  value: string;
}

/** 面板手里已有的全局上下文（bootstrap 里就有，不额外打接口）。 */
export interface DshGlobalContext {
  /** 数据目录（bootstrap.home）。 */
  home?: string;
  /** 主库路径（bootstrap.storePath）。 */
  storePath?: string;
  /** 生效的环境变量覆盖（bootstrap.envOverrides，空值 = 未设）。 */
  envOverrides?: Record<string, string | null>;
  /** 当前设置（bootstrap.settings）——只有白名单里的键会进提示词。 */
  settings?: Partial<Settings> | Record<string, unknown>;
  /** 目录树（bootstrap.tree，扁平、按 parent/sort 深度优先）。 */
  tree?: TreeNode[];
  /** 计数（bootstrap.counts）。 */
  counts?: { entries?: number };
}

/** 一次「交给 DSH」的输入。 */
export interface DshGlobalInput {
  mode: DshGlobalMode;
  /** 任务正文（人话：要 AI 做什么）。 */
  task: string;
  /** 配置字段（结构化补充：目标 / 约束 / 设置项…）。 */
  config?: DshConfigField[];
  context?: DshGlobalContext;
}

/**
 * 全局任务的会话复用 key。
 *
 * dsh-nx-sk 宿主按 `entryId` 记「条目 → 上次会话」（lib/client.js 的 entry-sessions），
 * 全局任务没有条目，就用这个固定串当 key：同一面板发多次 = 追加到同一条 DSH 会话，
 * 上下文连贯；不同条目仍各用各的会话，互不串台。
 */
export const DSH_GLOBAL_SESSION_KEY = 'nx-sk:dsh:global';

/** 模式元信息（页面标签与提示词抬头共用一份）。 */
export const DSH_GLOBAL_MODES: ReadonlyArray<{ id: DshGlobalMode; title: string; desc: string }> = [
  { id: 'tree', title: '目录结构', desc: '让 AI 整理条目树的父子关系与同级顺序（entry move / move-many）' },
  { id: 'env', title: '环境与设置', desc: '改库内全局设置（setting set）；NX_SK_* 环境变量是进程级的，只给改法不进库' },
  { id: 'custom', title: '自由任务', desc: '任何 nx-sk 全局任务：带上库上下文与纪律，怎么做写在任务正文里' },
];

/**
 * 可以进提示词 / 页面占位符的设置项白名单。
 *
 * 都是「全局含义」且不含凭据的项：routeApiKey / llmApiKey 这类明文凭据**不在此列**，
 * 页面与提示词都不读它们的值（要看就自己跑 `nx-sk setting get`）。
 */
export const DSH_SAFE_SETTING_KEYS: readonly string[] = [
  'entryScopeLimit', 'defaultViewMode', 'sidebarDefaultExpand', 'autoSaveFields',
  'fieldCopyIncludeJson', 'historyMode', 'historyCount', 'historyDays',
];

/** 提示词里最多带几条目录树节点（超出让 agent 自己读全量）。 */
export const DSH_TREE_LIMIT = 200;

function scalarText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * 某个模式的初始配置字段。
 *
 * env 模式只给**键名**、值一律留空：当前值住在「当前上下文」那一段，配置字段只表达
 * 「要改成什么」——否则模型分不清哪行是现状、哪行是目标，容易把没打算改的项重写一遍。
 */
export function presetDshConfig(mode: DshGlobalMode): DshConfigField[] {
  if (mode === 'tree') {
    return [
      { key: '目标父条目', value: '' },
      { key: '排序依据', value: '按我给的顺序；没给就保持现有顺序' },
      { key: '约束', value: '不删除条目、不改条目内容，只调整父子与同级顺序' },
    ];
  }
  if (mode === 'env') {
    return DSH_SAFE_SETTING_KEYS.map((key) => ({ key, value: '' }));
  }
  return [{ key: '', value: '' }];
}

/** 配置字段段：只列填了值的行（留空 = 不改），避免「键有值空」被读成「清空」。 */
function configLines(config: DshConfigField[] | undefined): string[] {
  const rows = (config || []).filter((row) => String(row?.value ?? '').trim());
  if (!rows.length) return ['（没有填任何配置字段）'];
  return rows.map((row) => {
    const key = String(row.key ?? '').trim() || '（未命名）';
    return `- ${key} → ${String(row.value).trim()}`;
  });
}

function envOverrideLine(overrides: DshGlobalContext['envOverrides']): string {
  const pairs = Object.entries(overrides || {}).filter(([, value]) => !!value);
  if (!pairs.length) return '（无）';
  return pairs.map(([key, value]) => `${key}=${value}`).join(' · ');
}

/** 设置摘要：**只读白名单**，凭据类设置一个字都不附。 */
function settingsLine(settings: DshGlobalContext['settings']): string {
  const bag = (settings || {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of DSH_SAFE_SETTING_KEYS) {
    const text = scalarText(bag[key]);
    if (text !== '') parts.push(`${key}=${text}`);
  }
  return parts.length ? parts.join(' · ') : '（无）';
}

function contextLines(ctx: DshGlobalContext): string[] {
  const lines: string[] = [];
  lines.push(`数据目录：${ctx.home || '（未知）'}`);
  lines.push(`主库：${ctx.storePath || '（未知）'}`);
  if (typeof ctx.counts?.entries === 'number') lines.push(`条目：${ctx.counts.entries} 条`);
  lines.push(`环境变量覆盖：${envOverrideLine(ctx.envOverrides)}`);
  lines.push(`设置：${settingsLine(ctx.settings)}`);
  lines.push('（凭据类设置 routeApiKey / llmApiKey 不附带原文；需要时自己跑 nx-sk setting get，别把凭据贴进回复或日志）');
  return lines;
}

/** 节点深度：沿 parent 往上数（成环 / 断链时停住，不让脏数据把渲染弄崩）。 */
function depthOf(node: TreeNode, byId: Map<string, TreeNode>): number {
  let depth = 0;
  const seen = new Set<string>([node.id]);
  let cur: TreeNode | undefined = node;
  while (cur?.parent && !seen.has(cur.parent)) {
    seen.add(cur.parent);
    depth += 1;
    cur = byId.get(cur.parent);
  }
  return depth;
}

/**
 * 目录树大纲：缩进表达层级，每行带 id（命令里要用的就是它）与 sort / 子条目数。
 * 超过 limit 条只带前 limit 条，末尾注明剩余数并给出读全量的命令。
 */
export function treeOutlineLines(tree: TreeNode[] | undefined, limit = DSH_TREE_LIMIT): string[] {
  const list = tree || [];
  if (!list.length) return ['（库里还没有条目）'];
  const byId = new Map(list.map((node) => [node.id, node]));
  const shown = list.slice(0, Math.max(0, limit));
  const out = shown.map((node) => {
    const pad = '  '.repeat(depthOf(node, byId));
    const bits = [`id=${node.id}`, node.parent ? `父=${node.parent}` : '根', `sort=${node.sort ?? 0}`];
    if (typeof node.childCount === 'number' && node.childCount > 0) bits.push(`子 ${node.childCount}`);
    return `${pad}- ${node.title || '（无名）'}（${bits.join(' · ')}）`;
  });
  if (list.length > shown.length) {
    out.push(`- …另有 ${list.length - shown.length} 条（用 nx-sk entry tree --json 读全量）`);
  }
  return out;
}

const SOP_TREE = [
  '读当前树：nx-sk entry tree --json（上面已带一份，动手前再读一次确认没变）',
  '移动一条：nx-sk entry move <条目id> --parent <父条目id|root>；插到某个兄弟前 / 后用 --before <兄弟id> / --after <兄弟id>',
  '显式序号：nx-sk entry move <条目id> --parent <父|root> --sort <n>',
  '批量移动：nx-sk entry move-many <id1,id2> --parent <父|root>',
  '先演练：上面每条命令都可以加 --dry-run，确认落点再真跑；成环会被拒绝（不能移进自己的子孙里），被拒就换父',
  '只改标题：nx-sk entry update <id> --title "…"（内容字段别顺手改）',
];

const SOP_ENV = [
  '看当前设置：nx-sk setting get（上面已带一份非凭据摘要）',
  '改设置：nx-sk setting set --set <键>=<值>（可重复给多个 --set；值按设置表类型校验，改完立刻对该库生效）',
  '可用键：entryScopeLimit（status 条数 1–50）/ defaultViewMode（card|doc）/ sidebarDefaultExpand（true|false）/ autoSaveFields / fieldCopyIncludeJson / historyMode（count|time）/ historyCount / historyDays',
  '环境变量是**进程级**，不进库：NX_SK_HOME（数据目录）/ NX_SK_STORE_DB（主库）/ NX_SK_STORE（旧 store.json 导入源）/ NX_SK_PASSPHRASE（密文口令）/ NX_SK_LLM_API_KEY（大模型 key 覆盖）',
  '环境变量的改法 = 改拉起 nx-sk serve 的那一层（shell 配置 / 服务脚本 / DSH 插件配置 nxSkHome），改完重启面板才生效；不要试图把环境变量写进设置表',
  '改完复核：nx-sk setting get',
];

const SOP_CUSTOM = [
  '命令清单：nx-sk help（按组看：nx-sk help entry / nx-sk help setting / nx-sk help file）',
  '读现状：nx-sk status（库概览）/ nx-sk entry tree --json（目录树）/ nx-sk setting get（设置）',
  '写操作尽量用现成命令；带 --dry-run 的先演练再真跑',
];

const DISCIPLINE = [
  '只用 nx-sk CLI 改数据（面板可以与 CLI 同时开着，改的是同一份库）；不要手改 nxsk.db / store.json。',
  '破坏性动作先演练：删除条目前想清楚（删一条会带走整棵子树），能改成移动就别删。',
  '做完用 nx-sk entry tree / nx-sk setting get 复核，并在回复里列出改了哪些条目 / 设置项。',
];

/**
 * 拼「交给 DSH」的全局提示词（纯函数，顺序固定，便于测试钉住）。
 *
 * 骨架：抬头 → 任务 → 配置字段 → 当前上下文 → 目录树 → 该模式怎么做（CLI 口径）→ 纪律。
 */
export function buildDshGlobalPrompt(input: DshGlobalInput): string {
  const mode: DshGlobalMode = input.mode === 'tree' || input.mode === 'env' ? input.mode : 'custom';
  const meta = DSH_GLOBAL_MODES.find((item) => item.id === mode) || DSH_GLOBAL_MODES[2];
  const ctx = input.context || {};
  const task = String(input.task ?? '').trim();

  const lines: string[] = [];
  lines.push(`请执行一条 nx-sk 的全局任务（${meta.title}）：不针对某一个字段，作用于整库 / 目录结构 / 全局设置。`);
  if (mode === 'tree') {
    lines.push('条目目录结构就是 nx-sk 的条目树：父子关系与同级顺序都由数据决定，改它用 CLI，不手改库文件。');
  } else if (mode === 'env') {
    lines.push('全局设置住在 nx-sk 库的设置表；NX_SK_* 环境变量是进程级的，只能改启动方式，不进库。');
  } else {
    lines.push('按下面的任务正文执行；上下文是面板刚刚读到的真实状态，与库不一致时以 CLI 读到的为准。');
  }
  lines.push('');
  lines.push('—— 任务 ——');
  lines.push(task || '（任务正文没填：按下面的配置字段执行）');
  lines.push('');
  lines.push('—— 配置字段（只列填了值的；留空 = 不改）——');
  lines.push(...configLines(input.config));
  lines.push('');
  lines.push('—— 当前上下文（面板读到的真实值）——');
  lines.push(...contextLines(ctx));
  lines.push('');
  lines.push('—— 目录树（缩进 = 层级；id 就是命令里要用的条目）——');
  lines.push(...treeOutlineLines(ctx.tree));
  lines.push('');
  lines.push('—— 怎么做（CLI 口径）——');
  lines.push(...(mode === 'tree' ? SOP_TREE : mode === 'env' ? SOP_ENV : SOP_CUSTOM));
  lines.push('');
  lines.push('—— 纪律 ——');
  lines.push(...DISCIPLINE);
  return lines.join('\n');
}
