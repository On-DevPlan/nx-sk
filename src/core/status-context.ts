// `status` 上下文（任务 #63；默认条目退役后保留库概览 + 提示词）。
//
// 默认条目（settings.defaultEntry）已整体删除：命令一律显式给条目定位，不再有
// 「省略 <ref> = 默认条目」的回落。`status` 因此改以全库为起点（根条目广度优先），
// 只提供「库里有什么（含 desc）+ 该怎么动」的概览，不再有「当前位置」锚点。
//
// 上下文条数上限仍来自设置 `entryScopeLimit`，`scopeLimitOf` 与 settings 校验共用同一口径。
import { childrenOf } from './tree.ts';
import type { Store, StoreEntry } from './store-shape.ts';

/** 默认 5 条：再多 agent 就开始把条目认串（任务 #63 的原始约束）。 */
export const DEFAULT_SCOPE_LIMIT = 5;
export const MAX_SCOPE_LIMIT = 50;

export interface StatusScopeEntry {
  id: string;
  title: string;
  desc: string;
  parent: string | null;
  /** 相对根条目的深度：根条目 = 0，直接子条目 = 1… */
  depth: number;
  childCount: number;
}

/** 上下文条数（设置 + 单次覆盖），夹在 1..50。 */
export function scopeLimitOf(store: Store, override?: unknown): number {
  const raw = override !== undefined && override !== null && override !== ''
    ? override
    : (store.settings as unknown as Record<string, unknown>).entryScopeLimit;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_SCOPE_LIMIT;
  return Math.max(1, Math.min(MAX_SCOPE_LIMIT, Math.trunc(n)));
}

function scopeEntry(store: Store, entry: StoreEntry, depth: number): StatusScopeEntry {
  return {
    id: entry.id,
    title: entry.title || '（无名）',
    desc: String(entry.desc ?? ''),
    parent: entry.parent ?? null,
    depth,
    childCount: childrenOf(store, entry.id).length,
  };
}

/**
 * 广度优先收集全库条目；先子后孙：上下文被截断时，至少把**根层条目**带全，
 * 而不是沿着第一条分支钻到第 9 层。
 */
function collectScope(store: Store): StatusScopeEntry[] {
  const out: StatusScopeEntry[] = [];
  const seen = new Set<string>();
  const queue: Array<{ entry: StoreEntry; depth: number }> = childrenOf(store, null)
    .map((entry) => ({ entry, depth: 0 }));
  let guard = 0;
  while (queue.length) {
    const { entry, depth } = queue.shift()!;
    if (seen.has(entry.id) || depth > 64) continue;
    seen.add(entry.id);
    out.push(scopeEntry(store, entry, depth));
    for (const child of childrenOf(store, entry.id)) queue.push({ entry: child, depth: depth + 1 });
    if (++guard > 5000) break;
  }
  return out;
}

export interface StatusContext {
  entries: StatusScopeEntry[];
  scope: { limit: number; count: number; total: number; truncated: boolean };
  prompt: string;
}

/** 提示词：CLI 返回的正文就是它——agent 拿一次 status 就有「库里有什么、怎么干」的上下文。 */
export function buildStatus(store: Store, { limit }: { limit?: unknown } = {}): StatusContext {
  const max = scopeLimitOf(store, limit);
  const full = collectScope(store);
  const entries = full.slice(0, max);
  const total = store.entries.length;
  const truncated = full.length > entries.length;
  const scope = { limit: max, count: entries.length, total, truncated };
  return { entries, scope, prompt: renderStatusPrompt({ entries, scope }) };
}

function lineOf(e: StatusScopeEntry): string {
  const dir = e.childCount ? ` · ${e.childCount} 个子条目` : '';
  const desc = e.desc ? ` —— ${e.desc}` : ' —— （未写说明）';
  const indent = '  '.repeat(Math.min(e.depth, 6));
  return `${indent}- ${e.title}（${e.id}）${dir}${desc}`;
}

function renderStatusPrompt(d: {
  entries: StatusScopeEntry[];
  scope: { limit: number; count: number; total: number; truncated: boolean };
}): string {
  const lines: string[] = [];
  lines.push('【你是谁】');
  lines.push('你是 nx-sk（本机个人资源管理器）的操作者。条目是唯一内容节点；');
  lines.push('字段结构与值都住在条目上，条目之间可以相互嵌套（有子条目就是文件夹）。');
  lines.push('');
  lines.push(`【当前库 · ${d.scope.count}/${d.scope.total} 条，最多 ${d.scope.limit} 条】`);
  for (const e of d.entries) lines.push(lineOf(e));
  const noDesc = d.entries.filter((e) => !e.desc).length;
  if (noDesc) lines.push(`其中 ${noDesc} 条还没写 desc：nx-sk entry list --missing-desc（补：entry update <条目> --desc "…"）`);
  if (!d.entries.length) lines.push('- （库里还没有条目：nx-sk entry add --title 新条目 --desc "一句话"）');
  if (d.scope.truncated) {
    lines.push(`注意：库里还有 ${d.scope.total - d.scope.count} 条没带出来。条目一多就容易认错，`);
    lines.push('先定位再操作，不要凭标题猜：');
    lines.push('  nx-sk entry search --q "关键词"          # 轻量搜索');
    lines.push('  nx-sk entry context <条目>                # 祖先链 + 直接子条目');
    lines.push('  nx-sk entry list --parent <条目>          # 列出某个父级的直接子条目');
  }
  lines.push('');
  lines.push('【规则】');
  lines.push('1. 所有命令都显式带条目定位：条目 id（e_...）或全库唯一标题。');
  lines.push('   没有默认条目——省略 <ref> 会直接报错（缺少条目定位），不会猜一个条目替你改。');
  lines.push('2. 写字段前先看真实字段：nx-sk entry fields --entry <条目>（字典）或 nx-sk entry get <条目>（本条现值）。');
  lines.push('   别猜字段 key；没见过的键会写成扩展字段，写错了要自己清理。');
  lines.push('3. 条目可以嵌套。先 nx-sk entry context / entry tree / entry search 定位，再动手。');
  lines.push('4. 每条条目都应该有 desc（一句话说明「这条是什么」）。新建：entry add --desc "…"；补写：entry update <条目> --desc "…"。');
  lines.push('5. 删除 / 移动 / 改标题必须显式给 <id>，避免手滑删掉整棵子树。');
  lines.push(`6. 上下文条数上限由设置 entryScopeLimit 控制（当前 ${d.scope.limit}，1–50）。`);
  lines.push('7. 不知道用哪种字段 / 字段怎么用：nx-sk field list 看全部字段的短描述，');
  lines.push('   nx-sk field describe <类型> 拿长描述（完整字段手册）与专属子命令。');
  lines.push('');
  lines.push('【常用命令】');
  lines.push('nx-sk status                                # 这份库概览（--json 取结构化字段）');
  lines.push('nx-sk entry get <条目>                      # 读条目');
  lines.push('nx-sk entry update <条目> --set 字段=值      # 改条目（先加 --dry-run）');
  lines.push('nx-sk entry add --title 新条目 --parent <id> --desc "一句话"');
  lines.push('nx-sk entry tree --json                     # 整棵目录树');
  lines.push('nx-sk task list                             # 跨条目列待领取的 source 命令任务');
  lines.push('nx-sk setting set --set entryScopeLimit=5');
  return lines.join('\n');
}

/** 给人看的一行摘要（`entry context` 等命令复用）。 */
export function describeEntry(_store: Store, entry: StoreEntry): string {
  return `${entry.title || '（无名）'}（${entry.id}）${entry.desc ? ` · ${entry.desc}` : ''}`;
}
