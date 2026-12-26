// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { BlenderAddAction } from './blender-add.ts';
import { BlenderGetAction } from './blender-get.ts';
import { BlenderHistoryListAction } from './blender-history-list.ts';
import { BlenderHistoryRestoreAction } from './blender-history-restore.ts';
import { BlenderListAction } from './blender-list.ts';
import { BlenderPutAction } from './blender-put.ts';
import { BlenderRmAction } from './blender-rm.ts';
import { BlenderStyleAddAction } from './blender-style-add.ts';
import { BlenderStyleRmAction } from './blender-style-rm.ts';
import { BlenderStyleSwitchAction } from './blender-style-switch.ts';
import { BlenderUpdateAction } from './blender-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  BlenderAddAction,
  BlenderGetAction,
  BlenderHistoryListAction,
  BlenderHistoryRestoreAction,
  BlenderListAction,
  BlenderPutAction,
  BlenderRmAction,
  BlenderStyleAddAction,
  BlenderStyleRmAction,
  BlenderStyleSwitchAction,
  BlenderUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { BlenderAddAction };
export { BlenderGetAction };
export { BlenderHistoryListAction };
export { BlenderHistoryRestoreAction };
export { BlenderListAction };
export { BlenderPutAction };
export { BlenderRmAction };
export { BlenderStyleAddAction };
export { BlenderStyleRmAction };
export { BlenderStyleSwitchAction };
export { BlenderUpdateAction };
