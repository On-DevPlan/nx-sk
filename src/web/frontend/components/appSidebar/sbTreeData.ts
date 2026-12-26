// 侧栏树的纯数据整理（任务 #175 从 index.tsx 拆出）：展开态落盘、行副标题、行菜单。
//
// 口径（评审 N04）：长标题被截成「资阳农村商…」时，同前缀的几条分不出谁是谁。
// 给「会被截断 / 同父级下有同前缀兄弟」的条目在第二行补区分信息：所属路径 + 更新时间。
// 这些计算不依赖 React 状态，拆出来既好单测，也让侧栏主组件留在行数预算内。
import type { TreeNode } from '../../../../shared/tree.ts';

/** 侧栏展开态落盘 key（跨会话记住哪些目录开着）。 */
export const SB_EXP_KEY = 'nx-sk-sidebar-expanded';

/**
 * 读回展开态；坏数据 / 隐私模式 / 从没落过盘一律返回 null。
 * #176：「落盘了空数组」= 用户主动收起全部（含「收起全部条目」按钮），要原样记住；
 * 与「从没选过 → 默认全展开」区分开，所以这里用 null 而不是 [] 表示没落过盘。
 */
export function loadExpandedKeys(): string[] | null {
  try {
    const raw = localStorage.getItem(SB_EXP_KEY);
    if (raw === null) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : null;
  } catch {
    return null;
  }
}

/** 侧栏第二行的更新时间：ISO → 本地 YYYY-MM-DD（无效/缺失返回空串）。 */
export function fmtUpdated(iso: unknown): string {
  if (!iso) return '';
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return '';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 每条条目的第二行副标题（不需要副标题的条目不在返回表里）。
 * 判据：标题长（侧栏里会被截断）或同父级下有同前缀兄弟时才显示。
 */
export function buildSubLines(tree: TreeNode[]): Map<string, string> {
  const prefixCount = new Map<string, number>();
  for (const n of tree) {
    const prefix = `${n.parent ?? ''}|${String(n.title || '（无标题）').slice(0, 4)}`;
    prefixCount.set(prefix, (prefixCount.get(prefix) || 0) + 1);
  }
  const pathOf = new Map<string, string>();
  const byId = new Map(tree.map((x) => [x.id, x]));
  for (const n of tree) {
    const names: string[] = [];
    const seen = new Set<string>([n.id]);
    let cur = n.parent ? byId.get(n.parent) : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      names.unshift(cur.title || '（无标题）');
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    pathOf.set(n.id, names.join(' › '));
  }
  const out = new Map<string, string>();
  for (const n of tree) {
    const fullTitle = n.title || '（无标题）';
    const sharedPrefix = (prefixCount.get(`${n.parent ?? ''}|${fullTitle.slice(0, 4)}`) || 0) > 1;
    const longTitle = fullTitle.length > 9;
    if (!sharedPrefix && !longTitle) continue;
    const path = pathOf.get(n.id) || '';
    const when = fmtUpdated(n.updatedAt);
    const parts: string[] = [];
    if (path) parts.push(path);
    if (when) parts.push(when);
    if (!parts.length) {
      const tags = (n.tags || []).map((t) => `#${t}`);
      if (tags.length) parts.push(tags.slice(0, 2).join(' '));
      else if (n.childCount) parts.push(`${n.childCount} 个子条目`);
      else parts.push('根条目');
    }
    out.set(n.id, parts.join(' · '));
  }
  return out;
}
