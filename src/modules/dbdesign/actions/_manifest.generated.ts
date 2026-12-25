// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { DbdesignExportAction } from './dbdesign-export.ts';
import { DbdesignGetAction } from './dbdesign-get.ts';
import { DbdesignImportAction } from './dbdesign-import.ts';
import { DbdesignLayoutAction } from './dbdesign-layout.ts';
import { DbdesignNoteAction } from './dbdesign-note.ts';
import { DbdesignParseAction } from './dbdesign-parse.ts';
import { DbdesignSetAction } from './dbdesign-set.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  DbdesignExportAction,
  DbdesignGetAction,
  DbdesignImportAction,
  DbdesignLayoutAction,
  DbdesignNoteAction,
  DbdesignParseAction,
  DbdesignSetAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { DbdesignExportAction };
export { DbdesignGetAction };
export { DbdesignImportAction };
export { DbdesignLayoutAction };
export { DbdesignNoteAction };
export { DbdesignParseAction };
export { DbdesignSetAction };
