// 字段字典：一个字段类型的实现住在 `./fields/<type>/`（三层同名目录，见 docs/field-architecture.md）；
// 这里只做**转出**，对外 API 与老的 `from './fields.ts'` 导入点完全不变。
// v15 起「条目模板」概念退役——字段结构长在条目自己的 entry_fields 行上，
// 这里只剩字段类型相关的跨类型基建。

// 类型清单在 src/shared/fields/types.ts（词汇表）；标签/规格在各类型 manifest，由 spec.ts 聚合。
export { FIELD_TYPES } from '../shared/fields/types.ts';
export { FIELD_TYPE_LABELS, FIELD_MANIFESTS } from '../shared/fields/spec.ts';

export {
  FILL_POLICIES,
  FILL_LABELS,
  fillPolicy,
  isExcludedField,
  BOOL_TRUE,
  BOOL_FALSE,
  SECRETISH_RE,
  looksSecretish,
  isSensitiveField,
  SCALAR_FIELD_TYPES,
  inferFieldType,
} from './fields/policy.ts';

// 「原始资料」袋的内置字段（每个条目自带；它不占组，袋子自己就是一块 UI）。
export {
  SOURCE_FIELD,
  LEGACY_SOURCE_GROUP_KEY,
  ensureSourceBuiltin,
} from './fields/source/builtin.ts';

// 结构树的唯一实现（v13）：后端与面板共用同一份（面板从 shared 直接 import）。
export { isContainerDef, normalizeDefTree } from '../shared/defTree.ts';
export { structureView } from '../shared/structureTree.ts';

