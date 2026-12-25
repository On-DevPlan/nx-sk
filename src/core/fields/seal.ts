// 写入封装表的兼容入口：唯一真相已并入各类型 index.ts（defineBehavior 的 seal）
// 与 registry.ts 的机械聚合 FIELD_SEAL；这里只做 re-export，外部 import 点保持可用。
export { FIELD_SEAL, sealOf } from './registry.ts';
