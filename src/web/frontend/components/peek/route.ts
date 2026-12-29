// Peek 子页的**字段抽象层路由登记**：所有有 Peek 子页的字段控件共用这一个 hook，
// 不再各自维护「只活在内存里的 open state」（刷新就丢，地址也不能直接打开）。
//
// 约定（与 util/entryRef.ts 的纯函数同源）：
//   · 地址栏：`#/entries?entry=<条目id>&peek=<字段 key>`
//   · 点开入口 → 把 peek 写回地址（replaceState）；关闭 → 清掉 peek（其它查询参数保留）
//   · 刷新 / 新标签页打开同一 URL → hook 初始即 open，对应字段的 Peek 子页直接打开
//   · 切换条目 / 手改地址（hashchange）→ 按新地址重新对齐；同一时刻只开一个字段
//
// 字段类型是否「有 Peek 子页」登记在 components/fields/index.ts 的 FIELD_CAPS.peek
// （tsc 穷举约束 + tests/unit/peek-route.test.mjs 钉住）。
import { useCallback, useEffect, useState } from 'react';
import { PEEK_ROUTE_EVENT, parseEntryRoute, syncPeekHash } from '../../util/entryRef.ts';

export { peekHash } from '../../util/entryRef.ts';

export type FieldPeekSetter = (open: boolean) => void;

/**
 * `useFieldPeek` 需要的字段上下文（最小契约）：只要有 `entryId` 就能把
 * Peek 开关写回地址栏；其余键由字段控件自己按需取用。
 *
 * 之前写成 `Record<string, unknown>` 时，把 `def`（字段定义）当上下文传进来
 * 也能通过类型检查——但 `def` 不是条目上下文，深链会静默失效。
 */
export interface FieldPeekContext {
  entryId?: unknown;
  [k: string]: unknown;
}

/**
 * 字段 Peek 子页的开关状态 = 地址栏里的 `?peek=<字段 key>`。
 * 只在有 Peek 子页的字段控件（grill / shortcut / source / artifact / quick / dbdesign / mindmap /
 * a2ui / visualize / svg-hub / html-hub / rive / blender）里调用。
 */
export function useFieldPeek(fieldKey: string, ctx?: FieldPeekContext): [boolean, FieldPeekSetter] {
  const key = String(fieldKey || '');
  const entryId = typeof ctx?.entryId === 'string' ? ctx.entryId : '';
  const matched = useCallback(() => {
    if (!key || !entryId || typeof window === 'undefined') return false;
    const route = parseEntryRoute(window.location.hash || '');
    return route.entry === entryId && route.peek === key;
  }, [key, entryId]);
  const [open, setOpenState] = useState<boolean>(matched);

  // 地址栏是唯一开关真相：刷新 / 前进后退 / 切条目 / 其它字段开关时重新对齐。
  useEffect(() => {
    const sync = () => setOpenState(matched());
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener(PEEK_ROUTE_EVENT, sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener(PEEK_ROUTE_EVENT, sync);
    };
  }, [matched]);

  const setOpen = useCallback<FieldPeekSetter>((next) => {
    setOpenState(next);
    if (!entryId) return; // 没有条目上下文（如独立演示）时只在本组件内开关
    if (!next) {
      // 关闭只清自己的参数：别的字段（或别的条目）的 peek 不误伤。
      const route = parseEntryRoute(window.location.hash || '');
      if (route.entry !== entryId || route.peek !== key) return;
    }
    syncPeekHash(entryId, next ? key : null);
  }, [entryId, key]);

  return [open, setOpen];
}
