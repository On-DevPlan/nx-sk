// 侧栏树的纯数据整理（任务 #175 从 index.tsx 拆出）：展开态落盘。
// 任务 #205：去掉行副标题（小字路径 + 更新时间）——侧栏里没必要，只保留标题一行。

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
