// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { HtmlHubAddAction } from './html-hub-add.ts';
import { HtmlHubFileAction } from './html-hub-file.ts';
import { HtmlHubGetAction } from './html-hub-get.ts';
import { HtmlHubHistoryListAction } from './html-hub-history-list.ts';
import { HtmlHubHistoryReadAction } from './html-hub-history-read.ts';
import { HtmlHubHistoryRestoreAction } from './html-hub-history-restore.ts';
import { HtmlHubLinkAction } from './html-hub-link.ts';
import { HtmlHubListAction } from './html-hub-list.ts';
import { HtmlHubPutAction } from './html-hub-put.ts';
import { HtmlHubRmAction } from './html-hub-rm.ts';
import { HtmlHubStyleAddAction } from './html-hub-style-add.ts';
import { HtmlHubStyleRmAction } from './html-hub-style-rm.ts';
import { HtmlHubStyleSwitchAction } from './html-hub-style-switch.ts';
import { HtmlHubUnlinkAction } from './html-hub-unlink.ts';
import { HtmlHubUpdateAction } from './html-hub-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  HtmlHubAddAction,
  HtmlHubFileAction,
  HtmlHubGetAction,
  HtmlHubHistoryListAction,
  HtmlHubHistoryReadAction,
  HtmlHubHistoryRestoreAction,
  HtmlHubLinkAction,
  HtmlHubListAction,
  HtmlHubPutAction,
  HtmlHubRmAction,
  HtmlHubStyleAddAction,
  HtmlHubStyleRmAction,
  HtmlHubStyleSwitchAction,
  HtmlHubUnlinkAction,
  HtmlHubUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { HtmlHubAddAction };
export { HtmlHubFileAction };
export { HtmlHubGetAction };
export { HtmlHubHistoryListAction };
export { HtmlHubHistoryReadAction };
export { HtmlHubHistoryRestoreAction };
export { HtmlHubLinkAction };
export { HtmlHubListAction };
export { HtmlHubPutAction };
export { HtmlHubRmAction };
export { HtmlHubStyleAddAction };
export { HtmlHubStyleRmAction };
export { HtmlHubStyleSwitchAction };
export { HtmlHubUnlinkAction };
export { HtmlHubUpdateAction };
