// 字段字典：条目模板的字段模板是**数据**，不是代码分支。
// agent 与面板都从同一份声明渲染，所以「CLI 能填的字段」与「面板能填的字段」不可能分叉。
//
// 一个字段类型的实现住在 `./fields/<type>/`（三层同名目录，见 docs/field-architecture.md）；
// 这里只做**转出**，对外 API 与老的 `from './fields.ts'` 导入点完全不变。
// 同层的跨类型基建：templates（内置模板）/ policy（填写策略与类型推断）/ diff（结构对账）/
// lookup（按 id/标题找模板）/ seed（播种）/ registry + seal（两张注册表）。

// 类型清单与标签的**唯一来源**在 src/shared/fields/types.ts（前后端共用）。
// 这里只做转出，保证老的 `from './fields.ts'` 导入点不用改。
export { FIELD_TYPES, FIELD_TYPE_LABELS } from '../shared/fields/types.ts';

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

export type { FieldTemplateDef } from './fields/templates.ts';

export {
  templateIds,
  getTemplate,
  templateSummaries,
  instantiateTemplate,
} from './fields/templates.ts';

// 「原始资料」袋的内置字段（每个条目模板自带；它不占组，袋子自己就是一块 UI）。
export {
  SOURCE_FIELD,
  LEGACY_SOURCE_GROUP_KEY,
  ensureSourceBuiltin,
} from './fields/source/builtin.ts';

export {
  seedTemplates,
  seedEntries,
  blankTemplate,
} from './fields/seed.ts';

export {
  groupFields,
  fieldDrift,
  mergeTemplate,
  fieldByKey,
  fieldByLabel,
  projectedFields,
} from './fields/diff.ts';

// 结构树的唯一实现（v13）：后端与面板共用同一份（面板从 shared 直接 import）。
export { isContainerDef, normalizeDefTree } from '../shared/defTree.ts';
export { structureView } from '../shared/structureTree.ts';

export {
  findTemplate,
  templateNames,
} from './fields/lookup.ts';

