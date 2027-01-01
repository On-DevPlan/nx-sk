import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

/** 面板视图的公共 props（工具页多数不收）。 */
export interface ViewProps {
  /**
   * 任务 #28：侧栏收起时侧栏行上的「＋」不可见，条目页的工具条要留一个
   * 「新建条目」兜底；侧栏展开时不再重复摆第二个新建入口。
   */
  sidebarCollapsed?: boolean;
  /** 任务 #49：条目页的「新建条目」也走统一创建弹窗。 */
  onCreateEntry?: () => void;
}

export interface ViewDef {
  id: string;
  title: string;
  order: number;
  tab?: false;
  component: LazyExoticComponent<ComponentType<ViewProps>>;
}

// 面板视图的**唯一**登记处。v15 起只有「条目」一个内容视图 + 工具页。
//
// 新增面板 = 在 src/web/frontend/pages/<id>/ 写组件（入口 index.tsx）+ 这里登记一行。
// tab 顺序由 order 决定；`tab: false` 的条目**不出现在导航里**，但仍必须登记。
//
// 注意：必须用**字面量** lazy(() => import('...'))：变量拼路径会让 Vite 静态分析不了，失去代码分割。
export const VIEWS: ViewDef[] = [
  // 任务 #127：条目视图仍是首页内容（order 最小 = 没选过时的默认落点），但入口只走
  // 左侧目录树——`tab: false` 让它不进侧栏底部工具导航，不再重复摆一个「条目」入口。
  { id: 'entries', title: '条目', order: 600, tab: false, component: lazy(() => import('../pages/entries/index.tsx')) },
  { id: 'files', title: '附件', order: 650, component: lazy(() => import('../pages/files/index.tsx')) },
  // 任务 #215：左侧栏底部的 dsh 工具页——**全局**任务台（目录结构整理 / 环境与设置 / 自由任务），
  // 任务正文 + 配置字段拼成提示词交给一个 DSH 会话（不在 DSH 面板里时只给复制）。
  { id: 'dsh', title: 'dsh', order: 850, component: lazy(() => import('../pages/dsh/index.tsx')) },
  { id: 'settings', title: '设置', order: 900, component: lazy(() => import('../pages/settings/index.tsx')) },
  // 任务 #96：按需求定位条目的调试控制台。`tab: false` = 不进导航，但深链 #/route 可达。
  { id: 'route', title: '定位调试', order: 950, tab: false, component: lazy(() => import('../pages/route/index.tsx')) },
];