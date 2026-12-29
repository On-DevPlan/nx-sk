// 字段 manifest 的**自注册表**（零 Node 依赖，浏览器与 CLI 共用）。
//
// 每个字段类型的知识住在它自己的目录：`src/shared/fields/<type>/manifest.ts`。
// 该文件在模块求值时调用 `registerFieldManifest(manifest)` 完成**自注册**；
// 运行时发现层（core/fields/registry.ts 的 fs 扫描 / web 的 Vite import.meta.glob）
// 只负责 import 各目录的 manifest.ts，不需要任何中央 import 表或类型清单。
//
// 这里只维护「注册过哪些 manifest」及其机械派生（按 order 排的 FIELD_TYPES / 标签 / detector）；
// 长描述（long）由 core 发现层从各目录 description.generated.ts 补齐（浏览器不需要打包手册）。
import type { FieldManifest, FieldSpec, FieldType } from './types.ts';
import { canonicalFieldType } from './types.ts';

const specsByType = new Map<string, FieldSpec>();

/** 已注册字段类型（**按 manifest 自己声明的 order 排序**；顺序是下拉框等可见行为的一部分）。 */
export const FIELD_TYPES: FieldType[] = [];

/** type → 完整规格（live 对象：注册/补长描述后就地刷新，已 import 的引用始终有效）。 */
export const FIELD_MANIFESTS: Record<FieldType, FieldSpec> = {};

/** type → 人读标签（面板下拉框 / 复制定位文案用；从各类型 manifest 机械派生）。 */
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {};

/** 新键类型推断 detector 清单：按 detectRank 排序，同 rank 按 order 顺序。 */
export const FIELD_DETECTORS: Array<{ type: FieldType; detect: (raw: unknown) => boolean }> = [];

const EMPTY_SPEC: FieldSpec = {
  type: 'text',
  label: '单行文本',
  short: '',
  long: '',
  subcommands: [],
  scenario: null,
  getCommand: null,
  detect: null,
  order: Number.MAX_SAFE_INTEGER,
};

function refresh(): void {
  const list = [...specsByType.values()]
    .sort((a, b) => a.order - b.order || a.type.localeCompare(b.type));
  for (const key of Object.keys(FIELD_MANIFESTS)) delete FIELD_MANIFESTS[key];
  for (const key of Object.keys(FIELD_TYPE_LABELS)) delete FIELD_TYPE_LABELS[key];
  FIELD_TYPES.length = 0;
  for (const spec of list) {
    FIELD_TYPES.push(spec.type);
    FIELD_MANIFESTS[spec.type] = spec;
    FIELD_TYPE_LABELS[spec.type] = spec.label;
  }
  const detectors = list
    .map((spec, index) => ({ spec, index }))
    .filter((x) => typeof x.spec.detect === 'function')
    .sort((a, b) => (a.spec.detectRank ?? 1000) - (b.spec.detectRank ?? 1000) || a.index - b.index)
    .map((x) => ({ type: x.spec.type, detect: x.spec.detect as (raw: unknown) => boolean }));
  FIELD_DETECTORS.length = 0;
  FIELD_DETECTORS.push(...detectors);
}

/**
 * 每个 `shared/fields/<type>/manifest.ts` 在模块求值时调用一次（自己声明自己的注册）。
 * 幂等：重复 import / HMR 重跑同一类型时覆盖旧项；order 冲突直接报错（顺序必须唯一）。
 */
export function registerFieldManifest(manifest: FieldManifest): void {
  if (!manifest || typeof manifest.type !== 'string' || !manifest.type.trim()) {
    throw new Error('registerFieldManifest: manifest.type 必须是非空字符串');
  }
  if (typeof manifest.order !== 'number' || !Number.isFinite(manifest.order)) {
    throw new Error(`字段类型 ${manifest.type}: manifest.order 必须是有限数字（展示顺序）`);
  }
  const conflict = [...specsByType.values()]
    .find((s) => s.type !== manifest.type && s.order === manifest.order);
  if (conflict) {
    throw new Error(`字段类型 ${manifest.type} 与 ${conflict.type} 的 manifest.order 冲突（都是 ${manifest.order}）`);
  }
  const prev = specsByType.get(manifest.type);
  specsByType.set(manifest.type, { ...manifest, long: prev?.long ?? '' });
  refresh();
}

/** core 发现层从本目录 description.generated.ts 读出长描述后拼进规格。 */
export function attachFieldLongDescription(type: string, long: string): void {
  const cur = specsByType.get(type);
  if (!cur) throw new Error(`attachFieldLongDescription: 字段类型 ${type} 还没有 manifest 注册`);
  specsByType.set(type, { ...cur, long });
  refresh();
}

/** 已注册的完整规格（按 order 排序）；core 注册表用它构建常量表。 */
export function registeredFieldSpecs(): FieldSpec[] {
  return FIELD_TYPES.map((type) => FIELD_MANIFESTS[type]);
}

/** 取某类型的规格 manifest；未知 / 历史脏类型退到 text（与 behaviorOf/controlOf 同口径）。 */
export function fieldSpecOf(type: unknown): FieldSpec {
  const key = canonicalFieldType(type);
  return FIELD_MANIFESTS[key] ?? FIELD_MANIFESTS.text ?? EMPTY_SPEC;
}
