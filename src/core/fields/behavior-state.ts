// 字段行为 / 封装的**运行时状态容器**（纯对象，无顶层 await、无目录扫描副作用）。
//
// 为什么单独一层：registry.ts 在顶层 await 中扫描目录并动态 import 行为目录；
// 而行为目录内部依赖的模块（vault / attachments / entrylist·reference 的 seal）
// 运行时要调 behaviorOf / sealOf。若它们直接 import registry.ts，就会和
// 「registry 正在 import 行为目录」形成 TLA 循环死锁；改为 import 本模块，
// 由 registry 在发现完成后把表填进来；所有调用都发生在启动完成后的运行时。
import type { FieldBehavior, FieldDescribe, SealHook } from '../../shared/fields/types.ts';
import { canonicalFieldType } from '../../shared/fields/types.ts';

export const FIELD_BEHAVIOR: Record<string, FieldBehavior> = {};
export const FIELD_SEAL: Record<string, SealHook | null> = {};

/** 取某类型的写入封装；没有类型级逻辑时返回 null（调用方再走敏感标量分支）。 */
export function sealOf(type: string): SealHook | null {
  const key = canonicalFieldType(type);
  return FIELD_SEAL[key] ?? null;
}

/** 取某类型的自描述（短描述 / 长描述 / 专属子命令）；未知类型退到 text。 */
export function describeOf(type: string): FieldDescribe {
  const key = canonicalFieldType(type);
  const behavior = FIELD_BEHAVIOR[key] ?? FIELD_BEHAVIOR.text;
  return behavior.describe;
}

/**
 * 取某类型的行为。类型不在清单里（历史脏数据）时退到 text。
 * 旧名 `debug` 经 canonicalFieldType 收口到 `reference`（#124），老 store 照常工作。
 */
export function behaviorOf(type: string): FieldBehavior {
  const key = canonicalFieldType(type);
  return FIELD_BEHAVIOR[key] ?? FIELD_BEHAVIOR.text;
}