// 字段行为装配器（字段架构评审 N01）：把「每类型共同的默认实现」与「本类型的 overrides」
// 合成完整的 FieldBehavior，同时把 describe 从该类型的 shared manifest 自动接上。
//
// 为什么要这层：
//   · 24 个 core/fields/<type>/index.ts 此前各自手写 describe: fieldDescribe(...)，
//     短描述 / 子命令 / 长描述分散在 core 与一张中央长描述表；现在这些知识都归
//     shared/fields/<type>/manifest.ts 的 manifest（唯一真相），本装配器只读它；
//   · 每个类型仍可覆盖任意钩子（差异留在自己目录）；没写的钩子用通用默认值；
//   · 返回 `{ behavior, seal }`：类型级封装（seal.ts / sealScalar）与行为同住一个
//     manifest 入口，registry 只做机械聚合，不再有第二张中央 seal 表。
import type { FieldBehavior, FieldDescribe, FieldType, SealHook } from '../../shared/fields/types.ts';
import { fieldSpecOf } from '../../shared/fields/spec.ts';
import {
  coerceText, identityRemap, identityReveal, isSensitiveDef, noRefs, noSubFields,
} from './common.ts';

export type FieldBehaviorOverrides =
  Pick<FieldBehavior, 'cell'>
  & Partial<Omit<FieldBehavior, 'describe' | 'cell'>>
  & { seal?: SealHook | null };

type DefaultHooks = Omit<FieldBehavior, 'describe' | 'cell'>;

const DEFAULT_HOOKS: DefaultHooks = {
  normalizeDef: () => {},
  coerce: coerceText,
  reveal: identityReveal,
  refs: noRefs,
  remap: identityRemap,
  format: () => null,
  sensitive: isSensitiveDef,
  subFields: noSubFields,
};

export interface DefinedFieldBehavior {
  behavior: FieldBehavior;
  seal: SealHook | null;
}

/** 合成一个字段类型的完整行为：describe 来自 shared manifest，钩子默认 + 每类型 overrides。 */
export function defineBehavior(type: FieldType, overrides: FieldBehaviorOverrides): DefinedFieldBehavior {
  const spec = fieldSpecOf(type);
  if (spec.type !== type) {
    throw new Error(`字段类型 ${type} 的 shared manifest 未注册（core/fields/${type}/index.ts 应在顶部 import shared/fields/${type}/manifest.ts）`);
  }
  const { seal = null, ...hooks } = overrides;
  // describe 的字段用 getter 实时代理到自注册表：长描述由 registry 发现层稍后才挂上，
  // 但这里拿到的 describe 对象须始终读到最新规格（独立 import 行为入口时先有短描述，registry 启动后补齐长描述）。
  const describe: FieldDescribe = {
    get short() { return fieldSpecOf(type).short; },
    get long() { return fieldSpecOf(type).long; },
    get subcommands() { return fieldSpecOf(type).subcommands; },
  };
  const behavior: FieldBehavior = {
    describe,
    ...DEFAULT_HOOKS,
    ...hooks,
  };
  return { behavior, seal };
}