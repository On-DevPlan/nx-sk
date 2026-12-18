// shared/fields/source 的入口：命令条目的解析器与状态机（见 ./command.ts）。
//
// 目录约定的要求是「每个 shared/fields/<type>/ 要有 index.ts 作为入口」，
// 具体实现留在 command.ts（职责单一：解析 + 状态），这里只做出口。
export * from './command.ts';
