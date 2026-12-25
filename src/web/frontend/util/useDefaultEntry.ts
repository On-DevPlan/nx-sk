// 置顶（= 默认条目，settings.defaultEntry）切换的**唯一前端实现**（任务 #57 第 2 轮收口）。
//
// 为什么收口：侧栏行尾图钉 / 右键菜单（appSidebar）与条目页「更多」菜单（pages/entries）
// 此前各写一份「读当前值 → PATCH → toast → reload」，defaultEntryId 的取值表达式也
// 各带一遍 cast——两份实现必然漂移成「侧栏置顶了、条目页还显示未置顶」（仓库里
// shared/listOrder.ts 对这类双份真相已有同款教训）。
//
// 真相来源仍然只有一份：settings.defaultEntry（CLI / status / 面板同一份，落盘不落前端
// 状态）。这里只做「读当前值 + 切换写回」，切换失败经 guard 弹 toast——此前侧栏是
// 裸 async，失败成了未处理的 rejection，界面毫无反馈。
import { useCallback } from 'react';
import { api } from '../api/client.ts';
import { useStore } from '../store.tsx';
import type { Boot } from '../../../shared/model.ts';

/** 当前置顶（默认条目）id；未设置为空串。类型走 shared/model.ts 的 Boot，取值不再各自 cast。 */
export function defaultEntryIdOf(boot: Boot | null | undefined): string {
  return String(boot?.settings?.defaultEntry ?? '').trim();
}

export interface DefaultEntryApi {
  /** 当前置顶的条目 id（空串 = 未设置）。 */
  defaultEntryId: string;
  /** 某个条目是否处于置顶态（id 为空一律 false）。 */
  isPinned: (id: string | null | undefined) => boolean;
  /** 切换置顶：已置顶 → 取消；未置顶 → 置顶。失败经 guard 弹 toast。 */
  toggle: (id: string) => Promise<void | undefined>;
}

export function useDefaultEntry(): DefaultEntryApi {
  const { boot, toast, guard, reload } = useStore();
  const defaultEntryId = defaultEntryIdOf(boot);
  const toggle = guard(async (id: string) => {
    const next = defaultEntryId === id ? '' : id;
    await api('/api/settings', { method: 'PATCH', body: { set: { defaultEntry: next } } });
    toast(next ? '已置顶（设为默认条目）' : '已取消置顶（清除默认条目）');
    await reload();
  });
  const isPinned = useCallback((id: string | null | undefined) => !!id && id === defaultEntryId, [defaultEntryId]);
  return { defaultEntryId, isPinned, toggle };
}
