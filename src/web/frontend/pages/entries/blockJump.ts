// 大纲点击 → 正文定位（任务 #94）。
//
// 抽成独立文件的两个理由：
//   1. 它要处理「目标在已折叠分组里、正文根本没渲染」这种情况——先展开祖先再跳，
//      逻辑比一行 scrollIntoView 长，留在页面里会把页面撑过行数预算；
//   2. 它是纯 DOM 操作 + 一次可选的 API 调用，与页面的草稿/保存状态无关，可以单独读。
import type { BlockView } from '../../../../shared/structureTree.ts';

export interface JumpDeps {
  key: string;
  structure: BlockView[];
  /** 目标条目 id；空表示没有选中条目（直接返回）。 */
  entryId: string;
  /** 展开某个容器（写库 + 重读由调用方给）。 */
  expand: (groupKey: string) => Promise<void>;
  /** 重读条目（展开之后要等它重渲染）。 */
  reload: () => Promise<unknown>;
}

/** 滚动到 `key` 对应的块并聚焦；块被折叠容器挡住时先展开再跳。 */
export function jumpToBlock({ key, structure, entryId, expand, reload }: JumpDeps): void {
  const attr = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const focus = () => {
    const el = document.querySelector(`[data-block="${attr}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('blk-focus');
    const input = el.querySelector<HTMLElement>('input, textarea, select');
    input?.focus({ preventScroll: true });
    setTimeout(() => el.classList.remove('blk-focus'), 1600);
  };
  if (document.querySelector(`[data-block="${attr}"]`)) { focus(); return; }

  // 没渲染 = 被折叠的祖先挡住了。把链上所有折叠容器收集起来（从近到远）。
  const parentOf = new Map(structure.map((n) => [n.key, n.parent ?? null]));
  const collapsed: string[] = [];
  let cur = parentOf.get(key) ?? null;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = structure.find((n) => n.key === cur);
    if (node?.props?.collapsed === true) collapsed.push(cur);
    cur = parentOf.get(cur) ?? null;
  }
  if (!collapsed.length || !entryId) return;
  void (async () => {
    for (const groupKey of collapsed) await expand(groupKey);
    await reload();
    // 等 React 把展开后的块挂上再定位。
    setTimeout(focus, 80);
  })();
}
