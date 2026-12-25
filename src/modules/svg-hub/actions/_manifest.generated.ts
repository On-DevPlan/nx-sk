// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { SvgHubAddAction } from './svg-hub-add.ts';
import { SvgHubGetAction } from './svg-hub-get.ts';
import { SvgHubHistoryListAction } from './svg-hub-history-list.ts';
import { SvgHubHistoryReadAction } from './svg-hub-history-read.ts';
import { SvgHubHistoryRestoreAction } from './svg-hub-history-restore.ts';
import { SvgHubListAction } from './svg-hub-list.ts';
import { SvgHubPutAction } from './svg-hub-put.ts';
import { SvgHubRmAction } from './svg-hub-rm.ts';
import { SvgHubStyleAddAction } from './svg-hub-style-add.ts';
import { SvgHubStyleRmAction } from './svg-hub-style-rm.ts';
import { SvgHubStyleSwitchAction } from './svg-hub-style-switch.ts';
import { SvgHubUpdateAction } from './svg-hub-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  SvgHubAddAction,
  SvgHubGetAction,
  SvgHubHistoryListAction,
  SvgHubHistoryReadAction,
  SvgHubHistoryRestoreAction,
  SvgHubListAction,
  SvgHubPutAction,
  SvgHubRmAction,
  SvgHubStyleAddAction,
  SvgHubStyleRmAction,
  SvgHubStyleSwitchAction,
  SvgHubUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { SvgHubAddAction };
export { SvgHubGetAction };
export { SvgHubHistoryListAction };
export { SvgHubHistoryReadAction };
export { SvgHubHistoryRestoreAction };
export { SvgHubListAction };
export { SvgHubPutAction };
export { SvgHubRmAction };
export { SvgHubStyleAddAction };
export { SvgHubStyleRmAction };
export { SvgHubStyleSwitchAction };
export { SvgHubUpdateAction };
