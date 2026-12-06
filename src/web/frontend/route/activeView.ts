// 「当前该显示哪个 tab」的解析规则 —— **一处实现，可以单测**。
//
// 抽出来的理由：这个项目在这里反复出过同一种错 ——「兜底不该兜的时候兜了」。
// 这类错在浏览器里肉眼很难发现（页面看起来一切正常，只是落在错的地方），
// 所以规则必须是纯函数 + 断言，而不是散在组件里的三元表达式。
//
// v15：没有「默认条目模板」了。解析顺序：显式选择（地址栏深链 / 本次会话点过的 tab）
// > 第一个 tab（条目视图）。

// 旧书签与 localStorage 里的别名（加密备份模块已删除，原 #/backup 落到「设置」）
export const LEGACY_VIEW: Record<string, string> = { backup: 'settings' };

/** 能被解析成「当前 tab」的最小形状。 */
export interface ViewTab {
  id: string;
  [k: string]: unknown;
}

export function normalizeViewId(id: string | null | undefined): string {
  return (id && LEGACY_VIEW[id]) || id || '';
}

/**
 * @param uiView  显式选择（空串 = 还没选过）
 * @param tabs    可用 tab。**boot 之前传空数组**
 * @param opts    boot 之前不做任何兜底：那时 tabs 还没到，兜底会顶掉深链。
 */
export function resolveActiveView<T extends ViewTab>(
  uiView: string | null | undefined,
  tabs: T[] | null | undefined,
  { booted = true }: { booted?: boolean } = {},
): T | null {
  const list = Array.isArray(tabs) ? tabs : [];
  const wanted = normalizeViewId(uiView);
  if (wanted) {
    const hit = list.find((t) => t.id === wanted);
    if (hit) return hit; // 显式选择永远优先
  }
  if (!booted) return null;
  return list[0] || null;
}