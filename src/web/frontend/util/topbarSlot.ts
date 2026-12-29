// 顶栏插槽（任务 #71）：App 顶栏（.crumbs）在「刷新数据」左边留一个空位，
// 条目页把自己的动作组（完整度胶囊 / 大纲 / 打码 / 更多）**渲染进这个空位**。
//
// 为什么用插槽而不是把状态搬进 App：这组控件的状态（当前条目的完整度、右栏大纲
// 折叠、打码开关、条目动作菜单）全在条目页里，搬到 App 等于把半个页面状态提上去；
// 插槽让 **DOM 位置归 App、状态留在条目页**，两边各管一段。
import { createContext, useContext } from 'react';

/** 顶栏插槽容器（.crumbs 里那个空 span）；null = 还没挂上 / 不在带顶栏的壳里。 */
export const TopbarSlotContext = createContext<HTMLElement | null>(null);

/** 取顶栏插槽（portal 的落点）。 */
export function useTopbarSlot(): HTMLElement | null {
  return useContext(TopbarSlotContext);
}
