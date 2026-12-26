// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { RiveAddAction } from './rive-add.ts';
import { RiveGetAction } from './rive-get.ts';
import { RiveHistoryListAction } from './rive-history-list.ts';
import { RiveHistoryRestoreAction } from './rive-history-restore.ts';
import { RiveListAction } from './rive-list.ts';
import { RivePutAction } from './rive-put.ts';
import { RiveRmAction } from './rive-rm.ts';
import { RiveStyleAddAction } from './rive-style-add.ts';
import { RiveStyleRmAction } from './rive-style-rm.ts';
import { RiveStyleSwitchAction } from './rive-style-switch.ts';
import { RiveUpdateAction } from './rive-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  RiveAddAction,
  RiveGetAction,
  RiveHistoryListAction,
  RiveHistoryRestoreAction,
  RiveListAction,
  RivePutAction,
  RiveRmAction,
  RiveStyleAddAction,
  RiveStyleRmAction,
  RiveStyleSwitchAction,
  RiveUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { RiveAddAction };
export { RiveGetAction };
export { RiveHistoryListAction };
export { RiveHistoryRestoreAction };
export { RiveListAction };
export { RivePutAction };
export { RiveRmAction };
export { RiveStyleAddAction };
export { RiveStyleRmAction };
export { RiveStyleSwitchAction };
export { RiveUpdateAction };
