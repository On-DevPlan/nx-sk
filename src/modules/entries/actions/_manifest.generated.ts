// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。
//
// 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm gen`**；模块的 index.ts 不需要改。
// 新鲜度由 tests/unit/action-manifest.test.mjs 对账。

import type { ActionClass } from '../../../runtime/action-base.ts';
import { EntryAddFieldAction } from './entry-add-field.ts';
import { EntryAddAction } from './entry-add.ts';
import { EntryBlockAddAction } from './entry-block-add.ts';
import { EntryBlockMoveAction } from './entry-block-move.ts';
import { EntryBlockRemoveAction } from './entry-block-remove.ts';
import { EntryBlockRestoreAction } from './entry-block-restore.ts';
import { EntryBlockSetAction } from './entry-block-set.ts';
import { EntryFieldHistoryAction } from './entry-field-history.ts';
import { EntryFieldRestoreAction } from './entry-field-restore.ts';
import { EntryFieldUpdateAction } from './entry-field-update.ts';
import { EntryFieldsAction } from './entry-fields.ts';
import { EntryGetAction } from './entry-get.ts';
import { EntryHistoryAction } from './entry-history.ts';
import { EntryKeysAction } from './entry-keys.ts';
import { EntryListAction } from './entry-list.ts';
import { EntryRemoveFieldAction } from './entry-remove-field.ts';
import { EntryRemoveManyAction } from './entry-remove-many.ts';
import { EntryRemoveAction } from './entry-remove.ts';
import { EntrySearchAction } from './entry-search.ts';
import { EntrySourceMarkAction } from './entry-source-mark.ts';
import { EntrySourceAction } from './entry-source.ts';
import { EntryTableAction } from './entry-table.ts';
import { EntryTaskAddAction } from './entry-task-add.ts';
import { EntryTaskHistoryAction } from './entry-task-history.ts';
import { EntryTaskListAction } from './entry-task-list.ts';
import { EntryTaskUpdateAction } from './entry-task-update.ts';
import { EntryUpdateAction } from './entry-update.ts';
import { KeyConsolidateAction } from './key-consolidate.ts';
import { KeyGetAction } from './key-get.ts';
import { KeyListAction } from './key-list.ts';
import { KeyRemoveAction } from './key-remove.ts';
import { KeySetAction } from './key-set.ts';
import { NamespaceAddAction } from './namespace-add.ts';
import { NamespaceListAction } from './namespace-list.ts';
import { NamespaceRemoveAction } from './namespace-remove.ts';
import { NamespaceUpdateAction } from './namespace-update.ts';
import { SourceAddAction } from './source-add.ts';
import { SourceEnsureAction } from './source-ensure.ts';
import { SourceGetAction } from './source-get.ts';
import { SourceListAction } from './source-list.ts';
import { SourceRemoveAction } from './source-remove.ts';
import { SourceUpdateAction } from './source-update.ts';

/** 本模块的全部 action 类（模块按这个顺序建实例）。 */
export const ACTIONS: readonly ActionClass[] = [
  EntryAddFieldAction,
  EntryAddAction,
  EntryBlockAddAction,
  EntryBlockMoveAction,
  EntryBlockRemoveAction,
  EntryBlockRestoreAction,
  EntryBlockSetAction,
  EntryFieldHistoryAction,
  EntryFieldRestoreAction,
  EntryFieldUpdateAction,
  EntryFieldsAction,
  EntryGetAction,
  EntryHistoryAction,
  EntryKeysAction,
  EntryListAction,
  EntryRemoveFieldAction,
  EntryRemoveManyAction,
  EntryRemoveAction,
  EntrySearchAction,
  EntrySourceMarkAction,
  EntrySourceAction,
  EntryTableAction,
  EntryTaskAddAction,
  EntryTaskHistoryAction,
  EntryTaskListAction,
  EntryTaskUpdateAction,
  EntryUpdateAction,
  KeyConsolidateAction,
  KeyGetAction,
  KeyListAction,
  KeyRemoveAction,
  KeySetAction,
  NamespaceAddAction,
  NamespaceListAction,
  NamespaceRemoveAction,
  NamespaceUpdateAction,
  SourceAddAction,
  SourceEnsureAction,
  SourceGetAction,
  SourceListAction,
  SourceRemoveAction,
  SourceUpdateAction,
];

// 再导出类本身：需要按类名引用（测试 / 插件）时不必再找文件。
export { EntryAddFieldAction };
export { EntryAddAction };
export { EntryBlockAddAction };
export { EntryBlockMoveAction };
export { EntryBlockRemoveAction };
export { EntryBlockRestoreAction };
export { EntryBlockSetAction };
export { EntryFieldHistoryAction };
export { EntryFieldRestoreAction };
export { EntryFieldUpdateAction };
export { EntryFieldsAction };
export { EntryGetAction };
export { EntryHistoryAction };
export { EntryKeysAction };
export { EntryListAction };
export { EntryRemoveFieldAction };
export { EntryRemoveManyAction };
export { EntryRemoveAction };
export { EntrySearchAction };
export { EntrySourceMarkAction };
export { EntrySourceAction };
export { EntryTableAction };
export { EntryTaskAddAction };
export { EntryTaskHistoryAction };
export { EntryTaskListAction };
export { EntryTaskUpdateAction };
export { EntryUpdateAction };
export { KeyConsolidateAction };
export { KeyGetAction };
export { KeyListAction };
export { KeyRemoveAction };
export { KeySetAction };
export { NamespaceAddAction };
export { NamespaceListAction };
export { NamespaceRemoveAction };
export { NamespaceUpdateAction };
export { SourceAddAction };
export { SourceEnsureAction };
export { SourceGetAction };
export { SourceListAction };
export { SourceRemoveAction };
export { SourceUpdateAction };
