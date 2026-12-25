// tree 模块 action 用到的内部辅助（从原 index.ts 抽出）。


export const json = (d: unknown) => JSON.stringify(d, null, 2);
