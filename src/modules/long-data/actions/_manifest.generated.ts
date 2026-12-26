// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { LongDataGetAction } from './long-data-get.ts';
import { LongDataListAction } from './long-data-list.ts';
import { LongDataPutAction } from './long-data-put.ts';
import { LongDataRmAction } from './long-data-rm.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  LongDataGetAction,
  LongDataListAction,
  LongDataPutAction,
  LongDataRmAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { LongDataGetAction };
export { LongDataListAction };
export { LongDataPutAction };
export { LongDataRmAction };
