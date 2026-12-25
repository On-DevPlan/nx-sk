// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { FileAddAction } from './file-add.ts';
import { FileCleanupAction } from './file-cleanup.ts';
import { FileContentAction } from './file-content.ts';
import { FileGetAction } from './file-get.ts';
import { FileListAction } from './file-list.ts';
import { FileOpenAction } from './file-open.ts';
import { FileRemoveAction } from './file-remove.ts';
import { FileRestoreAction } from './file-restore.ts';
import { FileUpdateAction } from './file-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  FileAddAction,
  FileCleanupAction,
  FileContentAction,
  FileGetAction,
  FileListAction,
  FileOpenAction,
  FileRemoveAction,
  FileRestoreAction,
  FileUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { FileAddAction };
export { FileCleanupAction };
export { FileContentAction };
export { FileGetAction };
export { FileListAction };
export { FileOpenAction };
export { FileRemoveAction };
export { FileRestoreAction };
export { FileUpdateAction };
